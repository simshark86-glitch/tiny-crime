"""Server locale per provare il gioco: http://localhost:8732

Come `python3 -m http.server`, ma dice al browser di non tenere copie dei
file (Cache-Control: no-store): dopo ogni modifica si ricarica sempre la
versione nuova di tutti i file, mai un miscuglio di vecchi e nuovi.
Risponde solo da questo computer (127.0.0.1).
"""

import http.server
import os

PORT = 8732


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), NoCacheHandler)
    print(f"Tiny Crime su http://localhost:{PORT}")
    server.serve_forever()
