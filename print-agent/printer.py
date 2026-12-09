import subprocess
from pathlib import Path
from typing import Optional

try:
    import win32print
    import win32con
except ImportError:
    win32print = None
    win32con = None

import config


def discover_printers():
    if win32print is None:
        return []
    flags = win32print.PRINTER_ENUM_LOCAL | win32print.PRINTER_ENUM_CONNECTIONS
    printers = win32print.EnumPrinters(flags)
    default = win32print.GetDefaultPrinter() if printers else None
    return [
        {
            'name': item[2],
            'default': item[2] == default,
        }
        for item in printers
        if len(item) > 2
    ]


def configured_printer_exists(printer_name: Optional[str] = None) -> bool:
    name = printer_name or config.PRINTER_NAME
    if not name:
        return False
    return any(printer['name'] == name for printer in discover_printers())


def printer_status(printer_name: Optional[str] = None):
    name = printer_name or config.PRINTER_NAME
    if win32print is None:
        return 'UNKNOWN', 'pywin32 is not installed'
    try:
        handle = win32print.OpenPrinter(name)
        try:
            status = win32print.GetPrinter(handle, 2).get('Status', 0)
            if status & (win32print.PRINTER_STATUS_OFFLINE |
                         win32print.PRINTER_STATUS_ERROR):
                return 'error', f'Windows printer status code: {status}'
            if status & win32print.PRINTER_STATUS_PAUSED:
                return 'offline', f'Printer is paused, status code: {status}'
            if status & win32print.PRINTER_STATUS_PRINTING:
                return 'busy', f'Printer is busy, status code: {status}'
            return 'online', f'Printer status code: {status}'
        finally:
            win32print.ClosePrinter(handle)
    except Exception as exc:
        return 'offline', str(exc)


def duplex_capability(printer_name: Optional[str] = None):
    name = printer_name or config.PRINTER_NAME
    if win32print is None or win32con is None or not name:
        return None
    try:
        handle = win32print.OpenPrinter(name)
        try:
            info = win32print.GetPrinter(handle, 2)
            if not hasattr(win32print, 'DeviceCapabilities'):
                return None
            capability = win32print.DeviceCapabilities(
                name,
                info.get('pPortName'),
                win32con.DC_DUPLEX,
                None,
                info.get('pDevMode'),
            )
            return bool(capability) if capability in (0, 1) else None
        finally:
            win32print.ClosePrinter(handle)
    except Exception:
        return None


def print_pdf(
    pdf_path: Path,
    duplex: bool,
    orientation: str,
) -> None:
    if not configured_printer_exists():
        raise RuntimeError(
            f'Configured printer "{config.PRINTER_NAME}" is not installed. '
            'Use printer discovery to configure the exact printer name.'
        )

    sumatra = Path(config.SUMATRA_PATH)
    if not sumatra.is_file():
        raise RuntimeError(
            f'SumatraPDF not found at "{sumatra}". Install it or set SUMATRA_PATH.'
        )
    if duplex and duplex_capability() is not True:
        raise RuntimeError('Duplex printing was requested, but the configured printer driver does not confirm duplex support.')

    print_settings = [
        'noscale',
        'paper=A4',
        'monochrome',
        'duplexlong' if duplex else 'simplex',
    ]
    if orientation == 'landscape':
        print_settings.append('landscape')
    elif orientation == 'portrait':
        print_settings.append('portrait')

    command = [
        str(sumatra),
        '-print-to',
        config.PRINTER_NAME,
        '-print-settings',
        ','.join(print_settings),
        str(pdf_path),
    ]
    subprocess.run(
        command,
        check=True,
        timeout=config.REQUEST_TIMEOUT_SECONDS,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
