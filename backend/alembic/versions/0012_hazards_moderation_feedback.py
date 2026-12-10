"""Averías con foto, moderación y «Reportar un problema»

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-10
"""
import sqlalchemy as sa
from alembic import op

revision = '0012'
down_revision = '0011'
branch_labels = None
depends_on = None

CATEGORIES = ('cable', 'poste', 'chispas', 'arbol_cables', 'arbol_calle', 'otra')
STATUSES = ('pending', 'published', 'rejected', 'removed')


def upgrade():
    op.add_column('users', sa.Column('hazard_blocked', sa.Boolean(), server_default='false', nullable=False))

    op.create_table(
        'hazard_reports',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('category', sa.Enum(*CATEGORIES, name='hazardcategory'), nullable=False),
        sa.Column('status', sa.Enum(*STATUSES, name='hazardstatus'), nullable=False, index=True),
        sa.Column('latitude', sa.Float(), nullable=False),
        sa.Column('longitude', sa.Float(), nullable=False),
        sa.Column('accuracy_m', sa.Float(), nullable=True),
        sa.Column('city', sa.String(128), nullable=True),
        sa.Column('barrio', sa.String(128), nullable=True),
        sa.Column('street', sa.String(256), nullable=True),
        sa.Column('comment', sa.String(280), nullable=True),
        sa.Column('taken_at', sa.DateTime(), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now()),
        sa.Column('photo_original', sa.String(256), nullable=False),
        sa.Column('photo_public', sa.String(256), nullable=False),
        sa.Column('blur_boxes', sa.JSON(), nullable=True),
        sa.Column('reviewed_at', sa.DateTime(), nullable=True),
        sa.Column('reviewed_by', sa.String(256), nullable=True),
        sa.Column('reject_reason', sa.String(32), nullable=True),
        sa.Column('published_at', sa.DateTime(), nullable=True),
        sa.Column('resolved_at', sa.DateTime(), nullable=True),
        sa.Column('seen_count', sa.Integer(), server_default='0', nullable=False),
        sa.Column('hidden_by_flags', sa.Boolean(), server_default='false', nullable=False),
    )
    op.create_table(
        'hazard_seen',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('hazard_id', sa.Integer(), sa.ForeignKey('hazard_reports.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('device_id', sa.String(128), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now()),
        sa.UniqueConstraint('hazard_id', 'device_id', name='uq_hazard_seen_device'),
    )
    op.create_table(
        'hazard_flags',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('hazard_id', sa.Integer(), sa.ForeignKey('hazard_reports.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('device_id', sa.String(128), nullable=False),
        sa.Column('reason', sa.String(32), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now()),
        sa.Column('resolved_at', sa.DateTime(), nullable=True),
    )
    op.create_table(
        'moderation_codes',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('email', sa.String(256), nullable=False, index=True),
        sa.Column('code_hash', sa.String(64), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.Column('attempts', sa.Integer(), server_default='0', nullable=False),
        sa.Column('used_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now()),
    )
    op.create_table(
        'moderation_sessions',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('token_hash', sa.String(64), nullable=False, unique=True, index=True),
        sa.Column('email', sa.String(256), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now()),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.Column('revoked_at', sa.DateTime(), nullable=True),
    )
    op.create_table(
        'moderation_log',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('email', sa.String(256), nullable=False),
        sa.Column('action', sa.String(32), nullable=False),
        sa.Column('hazard_id', sa.Integer(), nullable=True),
        sa.Column('detail', sa.String(256), nullable=True),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now()),
    )
    op.create_table(
        'feedback_messages',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('text', sa.Text(), nullable=False),
        sa.Column('email', sa.String(256), nullable=True),
        sa.Column('tech', sa.JSON(), nullable=True),
        sa.Column('device_hash', sa.String(64), nullable=False, index=True),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now()),
        sa.Column('sent_at', sa.DateTime(), nullable=True),
        sa.Column('send_attempts', sa.Integer(), server_default='0', nullable=False),
    )


def downgrade():
    for t in ('feedback_messages', 'moderation_log', 'moderation_sessions', 'moderation_codes',
              'hazard_flags', 'hazard_seen', 'hazard_reports'):
        op.drop_table(t)
    sa.Enum(name='hazardstatus').drop(op.get_bind(), checkfirst=True)
    sa.Enum(name='hazardcategory').drop(op.get_bind(), checkfirst=True)
    op.drop_column('users', 'hazard_blocked')
