from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db import get_db
from app.repositories.project_files import list_project_files
from app.repositories.projects import get_project
from app.schemas.project import ProjectFileRead
from app.services.file_storage import store_project_upload

router = APIRouter(prefix="/projects", tags=["project files"])


def require_project(session: Session, project_id: UUID) -> None:
    # This query scopes by parent project, but is not an authorization boundary without auth.
    if get_project(session, project_id, organization_id=None) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")


@router.post(
    "/{project_id}/files",
    response_model=ProjectFileRead,
    status_code=status.HTTP_201_CREATED,
)
async def upload_project_file(
    project_id: UUID,
    upload: UploadFile = File(...),
    session: Session = Depends(get_db),
) -> ProjectFileRead:
    require_project(session, project_id)
    return await store_project_upload(session, project_id, upload, get_settings())


@router.get("/{project_id}/files", response_model=list[ProjectFileRead])
def get_project_files(
    project_id: UUID, session: Session = Depends(get_db)
) -> list[ProjectFileRead]:
    require_project(session, project_id)
    return list_project_files(session, project_id)
