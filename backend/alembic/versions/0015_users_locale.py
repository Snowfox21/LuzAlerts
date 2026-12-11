"""Idioma de la app por dispositivo (users.locale) para los pushes

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-11
"""
import sqlalchemy as sa
from alembic import op

revision = '0015'
down_revision = '0014'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('locale', sa.String(8), server_default='es', nullable=False))


def downgrade():
    op.drop_column('users', 'locale')
