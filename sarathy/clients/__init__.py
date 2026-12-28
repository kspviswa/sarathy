"""Sarathy Clients: other machines that offer Sarathy a fixed set of tools.

A client (github.com/kspviswa/sarathyos) dials in to ``/ws/sc`` on the dashboard's
listener, proves its key, and waits until a person accepts it in the dashboard.
Every permission is decided on the client. Nothing here can widen it.
"""

from sarathy.clients.hub import ClientError, ClientHub, Work
from sarathy.clients.store import ClientStore

__all__ = ["ClientError", "ClientHub", "ClientStore", "Work"]
