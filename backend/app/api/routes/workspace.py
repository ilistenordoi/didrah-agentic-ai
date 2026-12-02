from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.access import local_access, require_scoped_project
from app.core.config import Settings, get_settings
from app.core.principal import AccessContext
from app.db import get_db
from app.services.questions import require_question
from app.services.workspace import project_workspace, question_workspace

router = APIRouter(prefix='/projects/{project_id}', tags=['workspaces'])


@router.get('/workspace')
def project_view(project_id: UUID, session: Session = Depends(get_db),
                 access: AccessContext = Depends(local_access), settings: Settings = Depends(get_settings)):
    project = require_scoped_project(session, project_id, access)
    return project_workspace(session, project, settings)


@router.get('/questions/{question_id}/workspace')
def question_view(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
                  access: AccessContext = Depends(local_access), settings: Settings = Depends(get_settings)):
    require_scoped_project(session, project_id, access)
    return question_workspace(session, require_question(session, project_id, question_id), settings)
