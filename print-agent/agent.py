import logging
import argparse
import copy
import shutil
import sys
import tempfile
import threading
import time
from pathlib import Path

import requests
from pypdf import PdfReader, PdfWriter

import config
import printer


logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s %(levelname)s %(message)s',
)
log = logging.getLogger('e-way-agent')


class AgentApiError(RuntimeError):
    pass


class AgentApi:
    def __init__(self):
        self.session = requests.Session()
        self.request_lock = threading.Lock()
        self.session.headers.update({
            'X-Agent-Id': config.AGENT_ID,
            'X-Agent-Token': config.AGENT_TOKEN,
            'Accept': 'application/json',
        })
        self.poll_interval = config.POLL_INTERVAL_SECONDS

    def request(self, method, path, **kwargs):
        url = f'{config.BACKEND_URL}{path}'
        kwargs.setdefault('timeout', config.REQUEST_TIMEOUT_SECONDS)
        kwargs['allow_redirects'] = False
        try:
            with self.request_lock:
                response = self.session.request(method, url, **kwargs)
        except requests.RequestException as exc:
            raise AgentApiError(f'Network error: {exc}') from exc

        if 300 <= response.status_code < 400:
            raise AgentApiError('Backend redirected the agent request; use the final HTTPS URL')
        if not 200 <= response.status_code < 300:
            try:
                body = response.json()
                message = body.get('error', {}).get('message', response.text[:300])
            except ValueError:
                message = response.text[:300]
            raise AgentApiError(f'API returned {response.status_code}: {message}')
        if response.headers.get('Content-Type', '').startswith('application/pdf'):
            return response
        if not response.content:
            return None
        return response.json()

    def register(self):
        return self.request('POST', '/api/agent/register', json={
            'agentId': config.AGENT_ID,
            'name': 'Library Windows Print Agent',
            'printerName': config.PRINTER_NAME,
        })

    def heartbeat(self, printer_status, test_result=None):
        body = {
            'printerName': config.PRINTER_NAME,
            'printerStatus': printer_status,
            'capabilities': {'duplex': printer.duplex_capability()},
        }
        if test_result:
            body['printerTestResult'] = test_result
        return self.request('POST', '/api/agent/heartbeat', json={
            **body,
        })

    def next_job(self):
        response = self.request('GET', '/api/agent/jobs/next')
        self.poll_interval = max(5, int(response.get('pollIntervalSeconds', config.POLL_INTERVAL_SECONDS)))
        return response.get('data')

    def claim_job(self, job_id):
        return self.request('POST', f'/api/agent/jobs/{job_id}/claim')

    def download_job(self, job_id):
        return self.request('GET', f'/api/agent/jobs/{job_id}/download')

    def report_status(self, job_id, status, reason=None):
        return self.request('POST', f'/api/agent/jobs/{job_id}/status', json={
            'status': status,
            'reason': reason,
        })

    def report_error(self, job_id, code, message):
        return self.request('POST', f'/api/agent/jobs/{job_id}/error', json={
            'code': code,
            'message': message,
        })

    def renew_job_lease(self, job_id):
        return self.request('POST', f'/api/agent/jobs/{job_id}/lease')


class JobLeaseRenewer:
    def __init__(self, api, job_id, interval_seconds):
        self.api = api
        self.job_id = job_id
        self.interval_seconds = interval_seconds
        self.stop_event = threading.Event()
        self.thread = threading.Thread(target=self._run, daemon=True)

    def _run(self):
        while not self.stop_event.wait(self.interval_seconds):
            try:
                self.api.renew_job_lease(self.job_id)
            except AgentApiError as exc:
                log.warning('Could not renew lease for job %s: %s', self.job_id, exc)

    def start(self):
        self.thread.start()

    def stop(self):
        self.stop_event.set()
        self.thread.join(timeout=config.REQUEST_TIMEOUT_SECONDS + 1)


def validate_download(data):
    if not data.startswith(b'%PDF-'):
        raise ValueError('Downloaded document is not a valid PDF')


def process_pdf(source: Path, destination: Path, job):
    validate_download(source.read_bytes())
    reader = PdfReader(str(source), strict=False)
    if reader.is_encrypted:
        raise ValueError('Downloaded PDF is password-protected')

    pages = job['selectedPages']
    if not pages:
        raise ValueError('No valid selected pages')
    if any(page < 1 or page > len(reader.pages) for page in pages):
        raise ValueError('Selected pages exceed the document page count')

    writer = PdfWriter()
    orientation = job['orientation']
    for _ in range(int(job['copies'])):
        for page_number in pages:
            page = copy.copy(reader.pages[page_number - 1])
            if orientation == 'portrait' and page.mediabox.width > page.mediabox.height:
                page.rotate(90)
            elif orientation == 'landscape' and page.mediabox.height > page.mediabox.width:
                page.rotate(90)
            writer.add_page(page)
    with destination.open('wb') as output:
        writer.write(output)


def process_job(api, job):
    job_id = job['jobId']
    temp_dir = Path(tempfile.mkdtemp(prefix='ewp-', dir=config.TEMP_DIRECTORY))
    spooler_attempted = False
    renewer = None
    try:
        api.claim_job(job_id)
        lease_seconds = max(30, int(job.get('leaseSeconds', 600)))
        renew_interval = min(config.LEASE_RENEW_SECONDS, max(10, lease_seconds // 3))
        renewer = JobLeaseRenewer(api, job_id, renew_interval)
        renewer.start()
        api.report_status(job_id, 'DOWNLOADING', 'Downloading authorized PDF')
        response = api.download_job(job_id)
        source = temp_dir / f'{job_id}.pdf'
        source.write_bytes(response.content)
        validate_download(response.content)

        api.report_status(job_id, 'PROCESSING', 'Applying selected pages and orientation')
        processed = temp_dir / f'{job_id}-processed.pdf'
        process_pdf(source, processed, job)

        api.report_status(
            job_id,
            'SUBMITTING_TO_PRINTER',
            'Beginning the Windows spooler handoff. A disconnect from this point requires physical review.',
        )
        spooler_attempted = True
        printer.print_pdf(
            processed,
            duplex=bool(job['duplex']),
            orientation=str(job['orientation']),
        )
        api.report_status(job_id, 'SUBMITTED_TO_PRINTER', 'Windows spooler accepted the document; physical output is not confirmed.')
        renewer.stop()
        api.report_status(
            job_id,
            'NEEDS_ADMIN_REVIEW',
            'PDF submitted to the Windows print spooler. Physical outcome requires librarian confirmation.',
        )
        log.info('Job %s submitted; awaiting librarian physical-outcome review', job_id)
    except Exception as exc:
        log.exception('Job %s failed', job_id)
        try:
            if spooler_attempted:
                api.report_status(job_id, 'NEEDS_ADMIN_REVIEW', f'Spooler outcome uncertain: {exc}')
            else:
                api.report_error(job_id, 'PRINT_AGENT_ERROR', str(exc))
        except Exception:
            log.exception('Could not report failure for job %s', job_id)
    finally:
        if renewer:
            renewer.stop()
        shutil.rmtree(temp_dir, ignore_errors=True)


def main():
    parser = argparse.ArgumentParser(description='E-Way to Print Windows Print Agent')
    parser.add_argument('--discover', action='store_true', help='List installed printers and exit')
    args = parser.parse_args()
    if args.discover:
        printers = printer.discover_printers()
        if not printers:
            print('No printers discovered. Install pywin32 and verify Windows printer access.')
            return
        for item in printers:
            print(f"{item['name']}{' (default)' if item['default'] else ''}")
        return

    try:
        config.validate()
    except RuntimeError as exc:
        log.error('%s', exc)
        sys.exit(2)

    config.TEMP_DIRECTORY.mkdir(parents=True, exist_ok=True)
    api = AgentApi()
    try:
        registration = api.register()
        requested_name = registration.get('data', {}).get('printerName')
        if requested_name:
            config.PRINTER_NAME = requested_name
    except AgentApiError as exc:
        log.error('Registration failed: %s', exc)
        sys.exit(3)

    while True:
        try:
            status, detail = printer.printer_status()
            log.info('Printer status: %s (%s)', status, detail)
            heartbeat = api.heartbeat(status)
            requested_name = heartbeat.get('data', {}).get('printerName')
            if requested_name and requested_name != config.PRINTER_NAME:
                config.PRINTER_NAME = requested_name
                status, detail = printer.printer_status()
            if heartbeat.get('data', {}).get('printerTestRequested'):
                test_status, test_message = printer.printer_status()
                api.heartbeat(test_status, {'status': test_status, 'message': test_message})

            if status != 'online':
                time.sleep(api.poll_interval)
                continue

            job = api.next_job()
            if job:
                log.info('Authorized job available: %s', job['jobId'])
                process_job(api, job)
            else:
                time.sleep(api.poll_interval)
        except AgentApiError as exc:
            log.warning('Agent communication interrupted: %s', exc)
            time.sleep(api.poll_interval)
        except Exception as exc:
            log.exception('Unexpected agent loop error: %s', exc)
            time.sleep(api.poll_interval)


if __name__ == '__main__':
    main()
