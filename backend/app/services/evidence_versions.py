import hashlib
from sqlalchemy import select
from app.models.intelligence import SourceVersion
from app.services.dataset_processing import original_path
from app.core.access import require_scoped_project
from app.repositories.project_files import get_project_file
from fastapi import HTTPException


def snapshot_source(session, project_id, file_id, settings, access):
    require_scoped_project(session, project_id, access)
    file = get_project_file(session, project_id, file_id)
    if file is None:
        raise HTTPException(404, 'File not found')
    digest = hashlib.sha256()
    path = original_path(file.storage_key, file.file_type, settings)
    with path.open('rb') as source:
        total = 0
        while chunk := source.read(65536):
            total += len(chunk)
            if total > settings.max_upload_size_bytes:
                raise HTTPException(422, 'Source exceeds processing limits')
            digest.update(chunk)
    sha = digest.hexdigest()
    previous = session.scalar(select(SourceVersion).where(SourceVersion.project_id == project_id, SourceVersion.file_id == file_id, SourceVersion.sha256 == sha))
    if previous:
        return previous
    version = SourceVersion(project_id=project_id, file_id=file_id, sha256=sha,
                            metadata_snapshot={'originalFilename':file.original_filename, 'fileType':file.file_type,
                                               'sourceDate':None, 'verificationStatus':'unverified', 'securityConcerns':[],
                                               'sizeBytes':total})
    session.add(version)
    session.flush()
    return version
