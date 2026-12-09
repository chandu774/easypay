# Windows Print Agent

The agent polls the E-Way to Print backend, atomically claims verified jobs, downloads PDFs through the agent API, processes page selections, and submits output to a configured Windows printer.

## Installation

1. Install Python 3.12 (the setup script also supports Python 3.13) on the library Windows computer.
2. Install SumatraPDF and verify `SumatraPDF.exe` is available.
3. Install an A4-capable, black-and-white printer and share it with Windows.
4. Open PowerShell in this folder.
5. Run `setup-agent.bat`.

## Configure

Copy `.env.example` to `.env`, then set:

```text
BACKEND_URL=https://your-backend.example
AGENT_ID=library-windows-1
AGENT_TOKEN=the-same-random-token-from-backend/.env
PRINTER_NAME=Exact Installed Printer Name
SUMATRA_PATH=C:\Program Files\SumatraPDF\SumatraPDF.exe
POLL_INTERVAL_SECONDS=10
```

Set `AGENT_TOKEN` in `backend/.env` to the same cryptographically random token of at least 32 characters. Keep both `.env` files private and do not put the token in command-line arguments or source control.

Discover printers:

```bat
.venv\Scripts\python.exe agent.py --discover
```

Or:

```bat
setup-agent.bat
```

Set `PRINTER_NAME` exactly to an installed printer name. The agent never silently chooses a different printer.

## Run

```bat
run-agent.bat
```

Remote backend URLs must use HTTPS. HTTP is accepted only for local loopback development, such as `http://localhost:5000`. The agent renews its job lease while processing so a long document cannot be claimed by another agent just because rendering or printing takes longer than one lease interval.

For automatic startup, use Windows Task Scheduler under the same Windows account that has access to the configured printer. Start `run-agent.bat` at logon, enable restart-on-failure, and do not store the agent token in task arguments. Verify the task after a Windows restart.

## Printing behavior

The agent:

- Uses SumatraPDF because PDF files require a PDF renderer before Windows printing.
- Processes selected pages with `pypdf`.
- Uses A4 and requests monochrome output.
- Applies long-edge duplex only if the Windows printer driver reports duplex capability; otherwise a duplex request fails safely. Single-sided requests explicitly select simplex.
- Expands selected pages and copies into one private processed PDF and submits it once to the Windows spooler.
- Applies portrait or landscape output.
- Rejects duplex requests until actual printer duplex support is verified and enabled.
- Reports spooler submission status, but never marks physical printing complete.
- Moves submitted jobs to `NEEDS_ADMIN_REVIEW` so the librarian confirms the physical outcome.

This version does not claim to detect physical pages, paper levels, or actual printer completion.

The agent reports the Windows driver's duplex capability in its heartbeat. An administrator can enable the student duplex option only after an online agent reports support. Changing printers or drivers requires rechecking that capability.
