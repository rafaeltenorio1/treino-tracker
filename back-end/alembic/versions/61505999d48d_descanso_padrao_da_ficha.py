"""descanso padrao da ficha

Revision ID: 61505999d48d
Revises: 7eee906a26aa
Create Date: 2026-12-13 18:34:03.797915

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '61505999d48d'
down_revision: Union[str, Sequence[str], None] = '7eee906a26aa'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('ficha', sa.Column('descanso_padrao_s', sa.SmallInteger(), server_default='90', nullable=False))
    # O autogenerate não compara restrições CHECK nem valores padrão: estes dois são à mão.
    op.create_check_constraint('check_ficha_descanso_padrao', 'ficha', 'descanso_padrao_s BETWEEN 0 AND 3600')
    op.alter_column('item_ficha', 'descanso_s',
               existing_type=sa.SMALLINT(),
               nullable=True,
               server_default=None)
    # Dados: 90 era o valor de quem não escolheu nada; agora isso é seguir o padrão (também 90).
    op.execute("UPDATE item_ficha SET descanso_s = NULL WHERE descanso_s = 90")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("""
        UPDATE item_ficha i SET descanso_s = f.descanso_padrao_s
        FROM ficha f WHERE f.id_ficha = i.id_ficha AND i.descanso_s IS NULL
    """)
    op.alter_column('item_ficha', 'descanso_s',
               existing_type=sa.SMALLINT(),
               nullable=False,
               server_default='90')
    op.drop_constraint('check_ficha_descanso_padrao', 'ficha', type_='check')
    op.drop_column('ficha', 'descanso_padrao_s')
