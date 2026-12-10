"""Modo temporal: reportes «hay luz» y vencimiento desde la última confirmación

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-10
"""
import sqlalchemy as sa
from alembic import op

revision = '0014'
down_revision = '0013'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('user_reports', sa.Column('kind', sa.String(16), server_default='sin_luz', nullable=False))
    op.add_column('user_reports', sa.Column('last_confirmed_at', sa.DateTime(), nullable=True))
    op.create_index('ix_user_reports_kind', 'user_reports', ['kind'])


def downgrade():
    op.execute("DELETE FROM user_reports WHERE kind <> 'sin_luz'")
    op.drop_index('ix_user_reports_kind', table_name='user_reports')
    op.drop_column('user_reports', 'last_confirmed_at')
    op.drop_column('user_reports', 'kind')
