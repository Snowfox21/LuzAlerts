"""Averías y zonas afectadas de fuentes externas (medios), sin foto ni autor

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-10
"""
import sqlalchemy as sa
from alembic import op

revision = '0013'
down_revision = '0012'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('hazard_reports', sa.Column('source', sa.String(16), server_default='user', nullable=False))
    op.add_column('hazard_reports', sa.Column('kind', sa.String(8), server_default='point', nullable=False))
    op.add_column('hazard_reports', sa.Column('radius_m', sa.Integer(), nullable=True))
    op.add_column('hazard_reports', sa.Column('sources', sa.JSON(), nullable=True))
    op.add_column('hazard_reports', sa.Column('refreshed_at', sa.DateTime(), nullable=True))
    op.alter_column('hazard_reports', 'user_id', nullable=True)
    op.alter_column('hazard_reports', 'photo_original', nullable=True)
    op.alter_column('hazard_reports', 'photo_public', nullable=True)
    op.create_index('ix_hazard_reports_source', 'hazard_reports', ['source'])


def downgrade():
    op.execute("DELETE FROM hazard_reports WHERE source <> 'user'")
    op.drop_index('ix_hazard_reports_source', table_name='hazard_reports')
    op.alter_column('hazard_reports', 'photo_public', nullable=False)
    op.alter_column('hazard_reports', 'photo_original', nullable=False)
    op.alter_column('hazard_reports', 'user_id', nullable=False)
    for col in ('refreshed_at', 'sources', 'radius_m', 'kind', 'source'):
        op.drop_column('hazard_reports', col)
