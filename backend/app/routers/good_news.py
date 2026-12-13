"""Buenas noticias (docs/design/buenas-noticias.md)."""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app import good_news as gn
from app.database import get_db
from app.schemas import utc_iso

router = APIRouter(prefix="/good-news", tags=["good-news"])


@router.get("")
async def good_news(hours: int = Query(1), db: AsyncSession = Depends(get_db)):
    """Dónde volvió la luz en la última hora (hours=1) o en el día (hours=24)."""
    if hours not in gn.PERIODS:
        raise HTTPException(status_code=422, detail=f"hours debe ser uno de {list(gn.PERIODS)}")
    items = await gn.good_news(db, hours)
    return {"hours": hours, "items": [{**i, "at": utc_iso(i["at"])} for i in items]}
