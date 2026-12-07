"""Recordatorio "¿Volvió la luz?": cuándo se le avisó al autor del reporte

Revision ID: 0011
Revises: 0010
Create Date: 2026-11-19
"""
from alembic import op

revision = '0011'
down_revision = '0010'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMP")


def downgrade():
    op.execute("ALTER TABLE user_reports DROP COLUMN IF EXISTS reminder_sent_at")
