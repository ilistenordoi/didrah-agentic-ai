from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.manager_decisions import create_manager_decision, list_manager_decisions
from app.repositories.projects import create_project, get_project, list_projects, update_project
from app.schemas.manager_decision import ManagerDecisionCreate, ManagerDecisionRead
from app.schemas.project import ProjectCreate, ProjectRead, ProjectUpdate
from app.schemas.question_calculation import QuestionCalculationRead
from app.schemas.strategy import StrategyConsultationRead, StrategyConsultationRequest
from app.services.llm_provider import InvalidProviderResponse, ProviderUnavailable
from app.services.strategy_consultation import CalculationDatasetNotFound, InvalidConsultation, consult
from app.core.config import get_settings

router = APIRouter(prefix="/projects", tags=["projects"])


def require_project(session: Session, project_id: UUID):
    # Until authenticated organization context exists, operations are scoped to unassigned projects.
    project = get_project(session, project_id, organization_id=None)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project_endpoint(
    data: ProjectCreate, session: Session = Depends(get_db)
) -> ProjectRead:
    return create_project(session, data, organization_id=None)


@router.get("", response_model=list[ProjectRead])
def list_projects_endpoint(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    session: Session = Depends(get_db),
) -> list[ProjectRead]:
    return list_projects(session, organization_id=None, offset=offset, limit=limit)


@router.get("/{project_id}", response_model=ProjectRead)
def get_project_endpoint(project_id: UUID, session: Session = Depends(get_db)) -> ProjectRead:
    return require_project(session, project_id)


@router.patch("/{project_id}", response_model=ProjectRead)
def update_project_endpoint(
    project_id: UUID,
    data: ProjectUpdate,
    session: Session = Depends(get_db),
) -> ProjectRead:
    project = require_project(session, project_id)
    return update_project(session, project, data)


@router.post(
    "/{project_id}/strategy/consult",
    response_model=StrategyConsultationRead | QuestionCalculationRead,
)
def consult_project_strategy(
    project_id: UUID,
    data: StrategyConsultationRequest,
    session: Session = Depends(get_db),
) -> StrategyConsultationRead | QuestionCalculationRead:
    project = require_project(session, project_id)
    if project.strategy_path != "brand":
        raise HTTPException(status_code=409, detail="Strategy consultation is currently available for Brand Strategy projects")
    try:
        return consult(session, project_id, data.question, get_settings(), data.calculation_request)
    except CalculationDatasetNotFound as exc:
        raise HTTPException(status_code=404, detail="Processed dataset file not found") from exc
    except ProviderUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (InvalidProviderResponse, InvalidConsultation) as exc:
        raise HTTPException(status_code=502, detail="LLM provider returned an unusable consultation response") from exc


@router.post(
    "/{project_id}/decisions",
    response_model=ManagerDecisionRead,
    status_code=status.HTTP_201_CREATED,
)
def create_project_decision(
    project_id: UUID,
    data: ManagerDecisionCreate,
    session: Session = Depends(get_db),
) -> ManagerDecisionRead:
    project = require_project(session, project_id)
    if project.strategy_path != "brand":
        raise HTTPException(status_code=409, detail="Decision capture is currently available for Brand Strategy projects")
    return create_manager_decision(session, project_id, data)


@router.get("/{project_id}/decisions", response_model=list[ManagerDecisionRead])
def list_project_decisions(
    project_id: UUID,
    session: Session = Depends(get_db),
) -> list[ManagerDecisionRead]:
    project = require_project(session, project_id)
    if project.strategy_path != "brand":
        raise HTTPException(status_code=409, detail="Decision capture is currently available for Brand Strategy projects")
    return list_manager_decisions(session, project_id)
