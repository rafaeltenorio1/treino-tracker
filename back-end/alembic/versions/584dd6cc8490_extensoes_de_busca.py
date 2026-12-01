"""extensoes de busca

Revision ID: 584dd6cc8490
Revises: 3c03ddb8c763
Create Date: 2026-12-01 22:59:47.630685

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '584dd6cc8490'
down_revision: Union[str, Sequence[str], None] = '3c03ddb8c763'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Extensões da busca de exercícios.

    - unaccent: compara sem acento ("triceps" acha "Tríceps").
    - pg_trgm: similaridade por trigramas, para tolerar erro de digitação ("supno" acha
      "Supino") e ordenar pelo resultado mais parecido.
    """
    op.execute("CREATE EXTENSION IF NOT EXISTS unaccent")
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP EXTENSION IF EXISTS pg_trgm")
    op.execute("DROP EXTENSION IF EXISTS unaccent")
