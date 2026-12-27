"""Keeps everything that opens websites away from this computer and its network.

Any name that leads to a private address is treated as not found, for Python (import does it) and for the browser (route)."""
import ipaddress
import os
import socket
import urllib.parse

_real = socket.getaddrinfo
PRIVATE_OK = os.environ.get("DESK_ALLOW_PRIVATE") == "true"  # tests only
# A company's proxy is reached by name or address like anything else, so it's let through.
_PROXIES = {urllib.parse.urlsplit(os.environ.get(k) or "").hostname for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy")} - {None}


def public(address):
    try:
        ip = ipaddress.ip_address(address.split("%")[0])
    except ValueError:
        return False
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return ip.is_global and not ip.is_multicast


def getaddrinfo(host, *args, **kwargs):
    found = _real(host, *args, **kwargs)
    name = host.decode() if isinstance(host, bytes) else host
    if PRIVATE_OK or name in _PROXIES:
        return found
    kept = [entry for entry in found if public(entry[4][0])]
    if not kept:
        raise socket.gaierror(socket.EAI_NONAME, "not a public address")
    return kept


socket.getaddrinfo = getaddrinfo
_known = {}


def allowed(url):
    parts = urllib.parse.urlsplit(url)
    if parts.scheme in ("data", "blob", "about"):
        return True
    if parts.scheme not in ("http", "https", "ws", "wss") or not parts.hostname:
        return False
    if parts.hostname not in _known:
        try:
            getaddrinfo(parts.hostname, None)
            _known[parts.hostname] = True
        except (OSError, UnicodeError):
            _known[parts.hostname] = False
    return _known[parts.hostname]


def route(r):
    try:
        r.continue_() if allowed(r.request.url) else r.abort()
    except Exception:  # noqa: BLE001 - the page went away meanwhile
        pass
