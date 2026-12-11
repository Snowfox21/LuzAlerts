// LuzAlerts — Datos de fuentes externas (medios): zona afectada y avería sin foto.
// El scraper lee las notas de los medios (ABC, La Nación, Hoy, RDN…). Lo que parece
// una avería con calle o barrio, o un evento masivo con ciudad, se publica solo,
// sin moderación, con «Por datos de una fuente externa». La moderación puede
// quitarlo después desde «Publicadas», y las denuncias lo ocultan como a las demás.
(() => {
  const AV = '#FB923C';
  const AV_BG = 'rgba(251,146,60,0.14)';
  const ZR = '#F87171';
  const ZR_BG = 'rgba(239,68,68,0.14)';

  const INews = p => <Ico {...p}><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><line x1="18" y1="14" x2="10" y2="14"/><line x1="15" y1="18" x2="10" y2="18"/><rect x="10" y="6" width="8" height="4" rx="1"/></Ico>;
  const IExt = p => <Ico {...p}><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></Ico>;
  const ITreeWire = p => <Ico {...p}><path d="M2 6h20"/><path d="M12 22v-6"/><path d="M8 16h8l-2-4h2l-4-6-4 6h2z"/></Ico>;
  const IFlag = p => <Ico {...p}><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></Ico>;
  const ICall = p => <Ico {...p}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></Ico>;
  const IMove = p => <Ico {...p}><polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></Ico>;
  const IDots = p => <Ico {...p}><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></Ico>;

  const AppBar = () => (
    <div style={{ height: 60, background: C.bg, display: 'flex', alignItems: 'center', padding: '0 8px', flexShrink: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, padding: '0 8px' }}><IZap size={22} color={C.amber}/><span style={{ fontSize: 20, fontWeight: 700, color: C.text }}>LuzAlerts</span></div>
      <Btn48><IGear size={22} color={C.textMuted}/></Btn48>
    </div>
  );
  const Handle = () => <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0 10px' }}><div style={{ width: 36, height: 4, borderRadius: 2, background: '#475569' }}/></div>;
  const Chip = ({ children, color, bg }) => <span style={{ background: bg, color, fontSize: 11, fontWeight: 700, letterSpacing: 0.8, padding: '3px 8px', borderRadius: 6 }}>{children}</span>;

  // «Por datos de una fuente externa»: la línea que reemplaza a la foto y al «Revisado».
  const SourceLine = ({ outlet = 'ABC Color', ago = 'hace 40 min', more = 0 }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(148,163,184,0.10)', borderRadius: 10, padding: '9px 10px' }}>
      <INews size={15} color={C.textMid}/>
      <span style={{ flex: 1, fontSize: 12, color: C.textMid, lineHeight: '16px' }}>
        Por datos de una fuente externa · <b style={{ color: C.text }}>{outlet}</b>{more > 0 ? ` y ${more} más` : ''}, {ago}
      </span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: C.amber }}>Ver la nota <IExt size={12} color={C.amber}/></span>
    </div>
  );

  /* 1. Mapa durante un temporal: zonas afectadas */
  const ExtZonesMap = () => (
    <LuzDevice bgColor={C.bg}>
      <AppBar/>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <DarkMap h={520} resolved="none"/>
        <svg width="393" height="520" style={{ position: 'absolute', inset: 0 }}>
          <ZoneMarker cx={150} cy={250} r={128}/>
          <ZoneMarker cx={330} cy={430} r={92} logo={22}/>
        </svg>
        <ZoneSummary place="Villa Morra, Asunción" active={3} planned={0} reports={6} averias={1}/>
        <div style={{ position: 'absolute', top: 112, left: 12, right: 12, zIndex: 3, background: 'rgba(127,29,29,0.92)', border: '1px solid rgba(248,113,113,0.45)', borderRadius: 12, padding: '9px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <svg width="22" height="22" viewBox="0 0 22 22" style={{ flexShrink: 0 }}><AveriaMarker cx={11} cy={11} size={20}/></svg>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Temporal: problemas en 2 zonas</div>
            <div style={{ fontSize: 12, color: '#FECACA' }}>Según medios. Tocá un círculo para ver más.</div>
          </div>
          <IRight size={16} color="#FECACA"/>
        </div>
        <MapLegend zona/>
        <div style={{ position: 'absolute', bottom: 24, right: 16, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ width: 48, height: 48, borderRadius: 24, background: C.surface, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 16px rgba(0,0,0,0.4)' }}><INav size={20} color={C.text}/></div>
          <div style={{ height: 56, paddingInline: 20, borderRadius: 28, background: C.amber, display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 20px rgba(251,191,36,0.35)' }}>
            <IWarn size={20} color="#0F172A"/><span style={{ fontSize: 16, fontWeight: 700, color: '#0F172A' }}>Sin luz</span>
          </div>
        </div>
      </div>
      <BottomNav active="map"/>
    </LuzDevice>
  );

  /* 2. Tarjeta de la zona afectada */
  const ExtZoneSheet = () => (
    <LuzDevice bgColor={C.bg}>
      <AppBar/>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <DarkMap h={420} resolved="none"/>
        <svg width="393" height="420" style={{ position: 'absolute', inset: 0 }}><ZoneMarker cx={190} cy={170} r={140}/></svg>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: C.surface, borderRadius: '16px 16px 0 0', padding: '0 16px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Handle/>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: -6 }}>
            <Chip color={ZR} bg={ZR_BG}>ZONA AFECTADA</Chip>
            <span style={{ fontSize: 12, color: C.textMuted }}>Desde hoy 06:10</span>
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: C.text }}>Temporal: cortes y cables caídos</div>
            <div style={{ fontSize: 13, color: C.textMid, marginTop: 2 }}>Asunción · la zona es aproximada</div>
          </div>
          <div style={{ fontSize: 13, color: C.textMid, lineHeight: '19px' }}>
            La ANDE informa que el temporal dejó sin luz al 80 % de sus clientes en Asunción y Central. Hay cables y árboles caídos en varios barrios.
          </div>
          <SourceLine outlet="RDN" ago="hace 2 h" more={2}/>
          <div style={{ display: 'flex', gap: 8, background: 'rgba(239,68,68,0.10)', borderRadius: 10, padding: '9px 10px' }}>
            <IWarn size={15} color={C.redL}/>
            <span style={{ flex: 1, fontSize: 12, color: C.textMid, lineHeight: '17px' }}>No toques ni te acerques a cables caídos. Si ves uno, llamá al 160.</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1, height: 44, borderRadius: 8, border: '1px solid #475569', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}><ICall size={15} color={C.text}/><span style={{ fontSize: 14, fontWeight: 500, color: C.text }}>Llamar al 160</span></div>
            <WhatsAppButton height={44} label="Compartir" compact/>
          </div>
        </div>
      </div>
      <BottomNav active="map"/>
    </LuzDevice>
  );

  /* 3. Avería de una fuente externa: sin foto, con la línea de la fuente */
  const ExtAveriaSheet = () => (
    <LuzDevice bgColor={C.bg}>
      <AppBar/>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <DarkMap h={420} resolved="none"/>
        <svg width="393" height="420" style={{ position: 'absolute', inset: 0 }}>
          <rect x={206 - 17} y={124 - 17} width="34" height="34" rx="7" fill="none" stroke="#fff" strokeWidth="2"/>
          <AveriaMarker cx={206} cy={124} size={28}/>
        </svg>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: C.surface, borderRadius: '16px 16px 0 0', padding: '0 16px 12px' }}>
          <Handle/>
          <div style={{ display: 'flex', gap: 12 }}>
            <div style={{ width: 72, height: 72, borderRadius: 12, background: AV_BG, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <ITreeWire size={34} color={AV}/>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <Chip color={AV} bg={AV_BG}>AVERÍA</Chip>
                <span style={{ fontSize: 12, color: C.textMuted }}>Hace 40 min</span>
              </div>
              <div style={{ fontSize: 16, fontWeight: 700, color: C.text }}>Árbol sobre los cables</div>
              <div style={{ fontSize: 13, color: C.textMid, marginTop: 2 }}>Av. Mcal. López y Brasilia, Villa Morra</div>
            </div>
          </div>
          <div style={{ marginTop: 12 }}><SourceLine/></div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <div style={{ flex: 1, height: 44, borderRadius: 8, background: AV, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>Yo también lo veo</span></div>
            <div style={{ flex: 1, height: 44, borderRadius: 8, border: '1px solid #475569', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}><ICall size={15} color={C.text}/><span style={{ fontSize: 14, fontWeight: 500, color: C.text }}>Llamar al 160</span></div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 10 }}>
            <IFlag size={12} color={C.textMuted}/><span style={{ fontSize: 12, color: C.textMuted }}>Ya no está / es un error</span>
          </div>
        </div>
      </div>
      <BottomNav active="map"/>
    </LuzDevice>
  );

  /* 4. Moderación: lo que vino de los medios se ve en «Publicadas» y se puede quitar */
  const Tile = ({ kind }) => (
    <div style={{ width: 76, height: 76, borderRadius: 8, flexShrink: 0, background: kind === 'zona' ? ZR_BG : AV_BG, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {kind === 'zona'
        ? <svg width="34" height="34" viewBox="0 0 34 34"><AveriaMarker cx={17} cy={17} size={30}/></svg>
        : <ITreeWire size={32} color={AV}/>}
    </div>
  );
  const ExtPublished = () => (
    <LuzDevice bgColor={C.bg}>
      <TopBar title="Moderación" left={<Btn48><IBack size={22} color={C.text}/></Btn48>} right={<Btn48><IDots size={20} color={C.textMuted}/></Btn48>}/>
      <div style={{ display: 'flex', gap: 8, padding: '0 16px 12px' }}>
        {[['Pendientes', 2], ['Denuncias', 1], ['Publicadas', null, true]].map(([l, n, on]) => (
          <div key={l} style={{ height: 34, paddingInline: 14, borderRadius: 17, background: on ? C.amber : 'transparent', border: on ? 'none' : '1px solid #475569', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: on ? 700 : 400, color: on ? '#0F172A' : C.textMid }}>{l}</span>
            {n && <span style={{ fontSize: 11, fontWeight: 700, color: '#0F172A', background: l === 'Denuncias' ? C.redL : C.amber, borderRadius: 9, padding: '0 6px' }}>{n}</span>}
          </div>
        ))}
      </div>
      <div style={{ padding: '0 16px 10px', fontSize: 12, color: C.textMuted, lineHeight: '17px' }}>Lo de los medios se publica solo. Si algo está mal, quitalo acá.</div>
      <div style={{ flex: 1, padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {[
          { kind: 'zona', c: 'Zona afectada · temporal', p: 'Asunción · radio 6 km', t: 'hace 2 h', src: 'RDN, ABC Color, Hoy' },
          { kind: 'av', c: 'Árbol sobre los cables', p: 'Av. Mcal. López y Brasilia, Villa Morra', t: 'hace 40 min', src: 'ABC Color' },
        ].map(it => (
          <div key={it.c} style={{ background: C.surface, borderRadius: 12, padding: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 12 }}>
              <Tile kind={it.kind}/>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><span style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{it.c}</span><span style={{ fontSize: 11, color: C.textMuted, whiteSpace: 'nowrap' }}>{it.t}</span></div>
                <span style={{ fontSize: 13, color: C.textMid }}>{it.p}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, color: C.textMuted, letterSpacing: 0.5 }}><INews size={12} color={C.textMuted}/>FUENTE EXTERNA · {it.src}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1, height: 36, borderRadius: 8, border: '1px solid #475569', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}><span style={{ fontSize: 13, color: C.text }}>Ver la nota</span><IExt size={12} color={C.text}/></div>
              <div style={{ flex: 1, height: 36, borderRadius: 8, background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 13, fontWeight: 700, color: C.redL }}>Quitar del mapa</span></div>
            </div>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 12, background: C.surface, borderRadius: 12, padding: 10 }}>
          <AveriaPhoto w={76} h={76} radius={8} badge={false} scene="cable"/>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: 15, fontWeight: 700, color: C.text }}>Cable caído</span><span style={{ fontSize: 11, color: C.textMuted }}>hace 3 h</span></div>
            <span style={{ fontSize: 13, color: C.textMid }}>Calle Pitiantuta, Sajonia</span>
          </div>
        </div>
      </div>
    </LuzDevice>
  );

  Object.assign(window, { ExtZonesMap, ExtZoneSheet, ExtAveriaSheet, ExtPublished });
})();
