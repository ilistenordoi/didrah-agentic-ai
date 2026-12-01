"""MVP owner scopes with server-managed bearer-token hashes and explicit local mode."""
import hashlib
import hmac
import json
from ipaddress import ip_address
from uuid import UUID
from fastapi import HTTPException, Request
from sqlalchemy.orm import Session
from app.core.principal import AccessContext, current_access
from app.repositories.projects import get_project

LocalAccessContext = AccessContext  # Compatibility with the first foundation increment.


def authenticate(request: Request, settings) -> AccessContext:
    if settings.access_mode == 'token' or settings.app_environment != 'development':
        authorization = request.headers.get('authorization', '')
        if not authorization.startswith('Bearer ') or len(authorization) > 1024:
            raise HTTPException(401, 'Authentication required')
        digest = hashlib.sha256(authorization[7:].encode()).hexdigest()
        try:
            configured = json.loads(settings.access_token_hashes.get_secret_value()) if settings.access_token_hashes else {}
            if not isinstance(configured, dict):
                raise ValueError()
            for token_hash, principal in configured.items():
                if isinstance(token_hash, str) and hmac.compare_digest(token_hash, digest):
                    owner = UUID(principal)
                    return AccessContext(owner, str(owner), 'token')
        except (ValueError, TypeError, AttributeError):
            raise HTTPException(503, 'Access configuration invalid') from None
        raise HTTPException(401, 'Authentication required')
    try:
        allowed = request.client is not None and ip_address(request.client.host).is_loopback
    except ValueError:
        allowed = False
    if not allowed or any(h in request.headers for h in ('forwarded', 'x-forwarded-for')):
        raise HTTPException(403, 'Only local single-user access is supported')
    origin = request.headers.get('origin')
    if origin and origin not in settings.cors_origin_list:
        raise HTTPException(403, 'Origin is not permitted')
    return AccessContext()


def local_access(request: Request) -> AccessContext:
    """Historical dependency name; now returns the authenticated request context."""
    access = current_access.get()
    if access is not None:
        return access
    from app.core.config import get_settings
    return authenticate(request, get_settings())


def require_scoped_project(session: Session, project_id: UUID, access: AccessContext):
    project = get_project(session, project_id, organization_id=access.organization_id)
    if project is None:
        raise HTTPException(404, 'Project not found')
    return project
