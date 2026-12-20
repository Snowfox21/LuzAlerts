"""Respuestas a «Reportar un problema» dentro de la app (docs/design/respuestas.md)

feedback_messages gana user_id (a qué dispositivo avisar), closed_at y
last_activity_at; feedback_replies guarda la conversación. Los mensajes
anteriores se enlazan a su dispositivo con el mismo hash que ya tenían:
sha256("feedback:" + device_id).

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-20
"""
import sqlalchemy as sa
from alembic import op

revision = '0018'
down_revision = '0017'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('feedback_messages', sa.Column(
        'user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True))
    op.create_index('ix_feedback_messages_user_id', 'feedback_messages', ['user_id'])
    op.add_column('feedback_messages', sa.Column('closed_at', sa.DateTime(), nullable=True))
    op.add_column('feedback_messages', sa.Column(
        'last_activity_at', sa.DateTime(), server_default=sa.func.now(), nullable=False))
    op.add_column('feedback_messages', sa.Column(
        'last_author', sa.String(8), server_default='user', nullable=False))
    op.execute("UPDATE feedback_messages SET last_activity_at = created_at")
    # Los mensajes viejos también reciben respuesta: mismo hash que en feedback.py.
    op.execute("""
        UPDATE feedback_messages f SET user_id = u.id
        FROM users u
        WHERE f.user_id IS NULL
          AND f.device_hash = encode(sha256(convert_to('feedback:' || u.device_id, 'UTF8')), 'hex')
    """)
    op.create_table(
        'feedback_replies',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('feedback_id', sa.Integer(),
                  sa.ForeignKey('feedback_messages.id', ondelete='CASCADE'), nullable=False),
        sa.Column('author', sa.String(8), nullable=False),
        sa.Column('text', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), nullable=True),
        sa.Column('read_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_feedback_replies_feedback_id', 'feedback_replies', ['feedback_id'])


def downgrade():
    op.drop_index('ix_feedback_replies_feedback_id', table_name='feedback_replies')
    op.drop_table('feedback_replies')
    op.drop_column('feedback_messages', 'last_author')
    op.drop_column('feedback_messages', 'last_activity_at')
    op.drop_column('feedback_messages', 'closed_at')
    op.drop_index('ix_feedback_messages_user_id', table_name='feedback_messages')
    op.drop_column('feedback_messages', 'user_id')
