from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ManagerDecision
from app.schemas.manager_decision import ManagerDecisionCreate


def create_manager_decision(
    session: Session, project_id: UUID, data: ManagerDecisionCreate
) -> ManagerDecision:
    decision = ManagerDecision(project_id=project_id, **data.model_dump())
    session.add(decision)
    session.commit()
    session.refresh(decision)
    return decision


def list_manager_decisions(session: Session, project_id: UUID) -> list[ManagerDecision]:
    statement = (
        select(ManagerDecision)
        .where(ManagerDecision.project_id == project_id)
        .order_by(ManagerDecision.created_at.desc(), ManagerDecision.id)
    )
    return list(session.scalars(statement).all())
