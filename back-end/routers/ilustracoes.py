from enum import StrEnum

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.exercicio import Exercicio
from models.ilustracao import Ilustracao

# Pública e só de leitura: a ficha compartilhada abre sem conta, e não há dado de ninguém aqui.
router = APIRouter(prefix="/ilustracoes", tags=["ilustracoes"])

# O endereço muda quando a imagem muda (versao): o navegador nunca precisa perguntar de novo.
GUARDAR_PARA_SEMPRE = {"Cache-Control": "public, max-age=31536000, immutable"}


class Formato(StrEnum):
    JPG = "jpg"
    GIF = "gif"


# Só a coluna pedida sai do banco: a lista usa a parada, 10 vezes menor que a animada.
IMAGENS = {
    Formato.JPG: (Ilustracao.parada, "image/jpeg"),
    Formato.GIF: (Ilustracao.animada, "image/gif"),
}


@router.get("/{versao}/{slug}.{formato}", response_class=Response)
async def obter(versao: str, slug: str, formato: Formato, db: AsyncSession = Depends(get_db)):
    coluna, tipo = IMAGENS[formato]
    conteudo = await db.scalar(
        select(coluna)
        .join(Exercicio, Exercicio.id_exercicio == Ilustracao.id_exercicio)
        .where(Exercicio.slug == slug, Ilustracao.versao == versao)
    )
    if conteudo is None:
        raise HTTPException(status_code=404, detail="Ilustração não encontrada.")
    return Response(conteudo, media_type=tipo, headers=GUARDAR_PARA_SEMPRE)
