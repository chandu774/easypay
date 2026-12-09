import ipaddress
import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv


load_dotenv(Path(__file__).with_name('.env'))


BACKEND_URL = os.getenv('BACKEND_URL', 'http://localhost:5000').rstrip('/')
AGENT_ID = os.getenv('AGENT_ID', '')
AGENT_TOKEN = os.getenv('AGENT_TOKEN', '')
PRINTER_NAME = os.getenv('PRINTER_NAME', '')
SUMATRA_PATH = os.getenv(
    'SUMATRA_PATH',
    r'C:\Program Files\SumatraPDF\SumatraPDF.exe',
)
POLL_INTERVAL_SECONDS = max(5, int(os.getenv('POLL_INTERVAL_SECONDS', '10')))
REQUEST_TIMEOUT_SECONDS = max(5, int(os.getenv('REQUEST_TIMEOUT_SECONDS', '30')))
LEASE_RENEW_SECONDS = max(10, int(os.getenv('LEASE_RENEW_SECONDS', '120')))
TEMP_DIRECTORY = Path(os.getenv('TEMP_DIRECTORY', str(Path(__file__).with_name('temp'))))


def validate():
    missing = [
        name
        for name, value in (
            ('AGENT_ID', AGENT_ID),
            ('AGENT_TOKEN', AGENT_TOKEN),
            ('PRINTER_NAME', PRINTER_NAME),
        )
        if not value
    ]
    if missing:
        raise RuntimeError(f"Missing configuration: {', '.join(missing)}")
    parsed_url = urlsplit(BACKEND_URL)
    if not parsed_url.hostname or parsed_url.username or parsed_url.password or parsed_url.query or parsed_url.fragment:
        raise RuntimeError('BACKEND_URL must be a base HTTP(S) URL without credentials, query, or fragment')
    try:
        is_loopback = parsed_url.hostname.lower() == 'localhost' or ipaddress.ip_address(parsed_url.hostname).is_loopback
    except ValueError:
        is_loopback = False
    if parsed_url.scheme != 'https' and not (parsed_url.scheme == 'http' and is_loopback):
        raise RuntimeError('BACKEND_URL must use HTTPS except for local loopback development')
    if len(AGENT_TOKEN) < 32:
        raise RuntimeError('AGENT_TOKEN must contain at least 32 characters')
