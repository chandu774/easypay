import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from pypdf import PdfReader, PdfWriter

import config
import printer
from agent import AgentApi, AgentApiError, process_pdf


class ProcessPdfTests(unittest.TestCase):
    def test_remote_backend_requires_https(self):
        values = {
            'AGENT_ID': 'library-agent',
            'AGENT_TOKEN': 'x' * 40,
            'PRINTER_NAME': 'Library printer',
        }
        with patch.multiple(config, **values, BACKEND_URL='http://10.0.0.5:5000'):
            with self.assertRaisesRegex(RuntimeError, 'must use HTTPS'):
                config.validate()

        with patch.multiple(config, **values, BACKEND_URL='https://printing.example.org'):
            config.validate()

    def test_agent_requests_do_not_follow_redirects(self):
        api = AgentApi()
        api.session.request = Mock(return_value=Mock(status_code=302))
        with self.assertRaisesRegex(AgentApiError, 'redirected'):
            api.request('GET', '/api/health')
        self.assertFalse(api.session.request.call_args.kwargs['allow_redirects'])

    def test_copies_rotate_independently(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'source.pdf'
            destination = Path(directory) / 'processed.pdf'
            writer = PdfWriter()
            writer.add_blank_page(width=200, height=100)
            with source.open('wb') as output:
                writer.write(output)

            process_pdf(source, destination, {
                'selectedPages': [1],
                'copies': 3,
                'orientation': 'portrait',
            })

            pages = PdfReader(str(destination)).pages
            self.assertEqual(len(pages), 3)
            self.assertEqual([page.rotation for page in pages], [90, 90, 90])

    def test_selected_page_order_is_repeated_for_each_copy(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'source.pdf'
            destination = Path(directory) / 'processed.pdf'
            writer = PdfWriter()
            writer.add_blank_page(width=100, height=200)
            writer.add_blank_page(width=200, height=100)
            with source.open('wb') as output:
                writer.write(output)

            process_pdf(source, destination, {
                'selectedPages': [2, 1],
                'copies': 2,
                'orientation': 'preserve',
            })

            pages = PdfReader(str(destination)).pages
            self.assertEqual(len(pages), 4)
            self.assertEqual(
                [(float(page.mediabox.width), float(page.mediabox.height)) for page in pages],
                [(200, 100), (100, 200), (200, 100), (100, 200)],
            )

    def test_printer_command_uses_long_edge_duplex_only_when_capability_is_confirmed(self):
        with tempfile.TemporaryDirectory() as directory:
            sumatra = Path(directory) / 'SumatraPDF.exe'
            document = Path(directory) / 'document.pdf'
            sumatra.write_bytes(b'')
            document.write_bytes(b'%PDF-1.7')
            with patch.object(config, 'SUMATRA_PATH', str(sumatra)), \
                    patch.object(config, 'PRINTER_NAME', 'Library Printer'), \
                    patch.object(printer, 'configured_printer_exists', return_value=True), \
                    patch.object(printer, 'duplex_capability', return_value=True), \
                    patch.object(printer.subprocess, 'run') as run:
                printer.print_pdf(document, duplex=True, orientation='portrait')
                self.assertIn('duplexlong', run.call_args.args[0][4])

                printer.print_pdf(document, duplex=False, orientation='portrait')
                self.assertIn('simplex', run.call_args.args[0][4])

    def test_duplex_print_is_rejected_without_driver_confirmation(self):
        with tempfile.TemporaryDirectory() as directory:
            sumatra = Path(directory) / 'SumatraPDF.exe'
            document = Path(directory) / 'document.pdf'
            sumatra.write_bytes(b'')
            document.write_bytes(b'%PDF-1.7')
            with patch.object(config, 'SUMATRA_PATH', str(sumatra)), \
                    patch.object(config, 'PRINTER_NAME', 'Library Printer'), \
                    patch.object(printer, 'configured_printer_exists', return_value=True), \
                    patch.object(printer, 'duplex_capability', return_value=None):
                with self.assertRaisesRegex(RuntimeError, 'does not confirm duplex support'):
                    printer.print_pdf(document, duplex=True, orientation='preserve')


if __name__ == '__main__':
    unittest.main()
