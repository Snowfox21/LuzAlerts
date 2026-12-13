"""Distritos y departamentos con bordes, e historial por hora (docs/design/distritos.md)

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-13
"""
import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geometry

revision = '0016'
down_revision = '0015'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'departments',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('name', sa.String(128), nullable=False, unique=True),
        sa.Column('source_id', sa.String(64), nullable=True),
        sa.Column('geom', Geometry('MULTIPOLYGON', srid=4326, spatial_index=False), nullable=False),
        sa.Column('geom_simple', Geometry('MULTIPOLYGON', srid=4326, spatial_index=False), nullable=False),
    )
    op.create_table(
        'districts',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('department_id', sa.Integer, sa.ForeignKey('departments.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('name', sa.String(128), nullable=False),
        sa.Column('source', sa.String(16), nullable=False, server_default='osm'),
        sa.Column('source_id', sa.String(64), nullable=True),
        sa.Column('geom', Geometry('MULTIPOLYGON', srid=4326, spatial_index=False), nullable=False),
        sa.Column('geom_simple', Geometry('MULTIPOLYGON', srid=4326, spatial_index=False), nullable=False),
        sa.UniqueConstraint('department_id', 'name', name='uq_district_department_name'),
    )
    # Índices GiST explícitos (no dependemos de los eventos de GeoAlchemy2).
    op.create_index('ix_departments_geom', 'departments', ['geom'], postgresql_using='gist')
    op.create_index('ix_districts_geom', 'districts', ['geom'], postgresql_using='gist')
    op.create_table(
        'district_hourly_stats',
        sa.Column('district_id', sa.Integer, sa.ForeignKey('districts.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('hour', sa.DateTime, primary_key=True),
        sa.Column('outage_minutes', sa.Float, nullable=False, server_default='0'),
        sa.Column('outages_started', sa.Integer, nullable=False, server_default='0'),
        sa.Column('reports_hay_luz', sa.Integer, nullable=False, server_default='0'),
        sa.Column('reports_sin_luz', sa.Integer, nullable=False, server_default='0'),
    )
    op.create_table(
        'district_stats_runs',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('last_hour', sa.DateTime, nullable=False),
    )


def downgrade():
    op.drop_table('district_stats_runs')
    op.drop_table('district_hourly_stats')
    op.drop_table('districts')
    op.drop_table('departments')
