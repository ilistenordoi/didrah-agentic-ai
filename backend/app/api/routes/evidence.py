from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.projects import get_project
from app.services.evidence_search import search_project
from app.schemas.project import EvidenceSearchRead

router = APIRouter(prefix="/projects", tags=["evidence discovery"])


@router.get("/{project_id}/evidence/search", response_model=EvidenceSearchRead)
def discover_project_sources(project_id: UUID, q: str = Query(min_length=1, max_length=200),
                             limit: int = Query(default=10, ge=1, le=25),
                             session: Session = Depends(get_db)):
    if get_project(session, project_id, organization_id=None) is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if not q.strip():
        raise HTTPException(status_code=422, detail="Search query cannot be empty")
    return search_project(session, project_id, q, limit)
