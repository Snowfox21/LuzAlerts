"""Id del envío en user_reports: un aviso guardado sin señal no se duplica

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-13
"""
import sqlalchemy as sa
from alembic import op

revision = '0017'
down_revision = '0016'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('user_reports', sa.Column('client_ref', sa.String(64), nullable=True))
    op.create_index(
        'ix_user_reports_user_client_ref', 'user_reports', ['user_id', 'client_ref'],
        unique=True, postgresql_where=sa.text('client_ref IS NOT NULL'),
    )


def downgrade():
    op.drop_index('ix_user_reports_user_client_ref', table_name='user_reports')
    op.drop_column('user_reports', 'client_ref')
