"""Server-owned identity; uploaded text and tool arguments cannot set this context."""
from contextvars import ContextVar
from dataclasses import dataclass
from uuid import UUID

@dataclass(frozen=True)
class AccessContext:
    organization_id: UUID | None = None
    actor_id: str = 'local-development'
    mode: str = 'local'

current_access: ContextVar[AccessContext | None] = ContextVar('didrah_access', default=None)
