from fastapi import HTTPException


def not_found(resource: str):
    raise HTTPException(status_code=404, detail=f"{resource} not found")


def conflict(message: str):
    raise HTTPException(status_code=409, detail=message)
