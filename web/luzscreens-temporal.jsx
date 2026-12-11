// LuzAlerts — Modo temporal: durante un temporal también mostramos dónde HAY luz.
// Se activa solo mientras hay una zona afectada (círculo rojo) de los medios.
// Verde = hay luz: zonas por barrio o ciudad según medios (círculo verde, más
// transparente que el rojo) y puntos «Acá hay luz» de vecinos (cuadrado verde con
// rayo). Lo vecinal (sin luz y hay luz) se quita solo si nadie lo confirma en 12 h.
(() => {
  const GREEN = '#4ADE80';
  const GREEN_BG = 'rgba(74,222,128,0.14)';
  const ZR = '#F87171';

  // Cuadrado verde con rayo: «acá hay luz» (vecino) y centro de la zona verde.
  const PowerMarker = ({ cx, cy, size = 26 }) => {
    const h = size / 2;
    return (
      <g>
        <rect x={cx - h} y={cy - h} width={size} height={size} rx={size * 0.22} fill={GREEN} stroke="#0F172A" strokeWidth="1.5"/>
        <g transform={`translate(${cx - h * 0.62} ${cy - h * 0.62}) scale(${size / 38})`}>
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" fill="#0F172A"/>
        </g>
      </g>
    );
  };
  // Zona con luz (según medios): verde casi transparente, más que la roja.
  const GreenZone = ({ cx, cy, r = 70, logo = 22 }) => (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#22C55E" fillOpacity="0.06" stroke={GREEN} strokeOpacity="0.5" strokeWidth="1.5" strokeDasharray="6 5"/>
      <PowerMarker cx={cx} cy={cy} size={logo}/>
    </g>
  );
  const PM = ({ size = 30 }) => <svg width={size} height={size} viewBox="0 0 30 30" style={{ flexShrink: 0 }}><PowerMarker cx={15} cy={15} size={26}/></svg>;
  const GZ = ({ size = 30 }) => (
    <svg width={size} height={size} viewBox="0 0 30 30" style={{ flexShrink: 0 }}>
      <circle cx="15" cy="15" r="13" fill="#22C55E" fillOpacity="0.12" stroke={GREEN} strokeWidth="1.3" strokeDasharray="3 2.5"/>
      <PowerMarker cx={15} cy={15} size={13}/>
    </svg>
  );
  const RZ = ({ size = 30 }) => (
    <svg width={size} height={size} viewBox="0 0 30 30" style={{ flexShrink: 0 }}>
      <circle cx="15" cy="15" r="13" fill="#EF4444" fillOpacity="0.18" stroke={ZR} strokeWidth="1.3" strokeDasharray="3 2.5"/>
      <AveriaMarker cx={15} cy={15} size={13}/>
    </svg>
  );

  const INews = p => <Ico {...p}><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><line x1="18" y1="14" x2="10" y2="14"/><line x1="15" y1="18" x2="10" y2="18"/><rect x="10" y="6" width="8" height="4" rx="1"/></Ico>;
  const IExt = p => <Ico {...p}><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></Ico>;
  const IClock = p => <Ico {...p}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></Ico>;
  const IPlug = p => <Ico {...p}><path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/></Ico>;

  const AppBar = () => (
    <div style={{ height: 60, background: C.bg, display: 'flex', alignItems: 'center', padding: '0 8px', flexShrink: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, padding: '0 8px' }}><IZap size={22} color={C.amber}/><span style={{ fontSize: 20, fontWeight: 700, color: C.text }}>LuzAlerts</span></div>
      <Btn48><IGear size={22} color={C.textMuted}/></Btn48>
    </div>
  );
  const Handle = () => <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0 10px' }}><div style={{ width: 36, height: 4, borderRadius: 2, background: '#475569' }}/></div>;
  const Chip = ({ children, color, bg }) => <span style={{ background: bg, color, fontSize: 11, fontWeight: 700, letterSpacing: 0.8, padding: '3px 8px', borderRadius: 6 }}>{children}</span>;
  const StormMiniMap = ({ h = 190 }) => (
    <div style={{ position: 'relative', height: h, borderRadius: 16, overflow: 'hidden' }}>
      <DarkMap h={h} resolved="none"/>
      <svg width="345" height={h} style={{ position: 'absolute', inset: 0 }}>
        <circle cx={120} cy={h / 2} r={95} fill="#EF4444" fillOpacity="0.10" stroke="#EF4444" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="6 5"/>
        <AveriaMarker cx={120} cy={h / 2} size={22}/>
        <GreenZone cx={250} cy={h / 2 - 20} r={55} logo={20}/>
        <GreenZone cx={300} cy={h / 2 + 45} r={40} logo={18}/>
        <PowerMarker cx={70} cy={h / 2 + 50} size={18}/>
      </svg>
    </div>
  );

  /* 1. Primera pantalla durante el temporal (onboarding y hoja para quien ya usa la app) */
  const TemporalIntro = ({ sheet = false }) => {
    const body = (
      <>
        <span style={{ alignSelf: 'flex-start', background: 'rgba(239,68,68,0.16)', color: ZR, fontSize: 11, fontWeight: 700, letterSpacing: 0.8, padding: '3px 8px', borderRadius: 6 }}>MODO TEMPORAL</span>
        <div style={{ fontSize: sheet ? 22 : 28, fontWeight: 700, color: C.text, lineHeight: sheet ? '28px' : '34px', letterSpacing: '-0.4px' }}>Durante el temporal, marcá dónde hay luz</div>
        <div style={{ fontSize: 15, color: C.textMid, lineHeight: '22px' }}>
          Mientras dure, también mostramos dónde ya volvió la luz, según medios y vecinos. Si tenés luz, marcalo: tus vecinos sabrán adónde ir a cargar el celular.
        </div>
        <StormMiniMap/>
        <div style={{ background: C.surface, borderRadius: 14, padding: '4px 12px' }}>
          {[
            [<GZ key="g"/>, 'Volvió la luz', 'Barrios o ciudades donde los medios dicen que ya hay luz. La zona es aproximada.'],
            [<PM key="p"/>, 'Acá hay luz', 'Lo marcó un vecino. Si nadie lo confirma en 12 h, se quita.'],
            [<RZ key="r"/>, 'Zona afectada', 'Cortes y averías en la zona, según medios.'],
          ].map(([icon, t, b], i, a) => (
            <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 0', borderBottom: i < a.length - 1 ? `1px solid ${C.border}` : 'none' }}>
              {icon}
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{t}</div>
                <div style={{ fontSize: 12, color: C.textMid, lineHeight: '17px' }}>{b}</div>
              </div>
            </div>
          ))}
        </div>
        <div style={{ flex: 1 }}/>
        <div style={{ height: 52, borderRadius: 12, background: GREEN, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <IZap size={18} color="#0F172A"/><span style={{ fontSize: 16, fontWeight: 700, color: '#0F172A' }}>Tengo luz, marcarlo</span>
        </div>
        <div style={{ textAlign: 'center', fontSize: 14, color: C.textMuted }}>{sheet ? 'Ahora no' : 'Siguiente'}</div>
      </>
    );
    if (sheet) {
      return (
        <LuzDevice bgColor={C.bg}>
          <div style={{ position: 'absolute', inset: 0, zIndex: 0 }}><DarkMap h={852} resolved="none"/></div>
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1 }}/>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: 70, zIndex: 2, background: C.bg, borderRadius: '24px 24px 0 0', padding: '0 20px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Handle/>{body}
          </div>
        </LuzDevice>
      );
    }
    return (
      <LuzDevice bgColor={C.bg} time="9:15">
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, padding: '20px 24px 24px' }}>{body}</div>
      </LuzDevice>
    );
  };

  /* 2. Mapa en modo temporal */
  const TemporalMap = () => (
    <LuzDevice bgColor={C.bg}>
      <AppBar/>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <DarkMap h={520} resolved="none"/>
        <svg width="393" height="520" style={{ position: 'absolute', inset: 0 }}>
          <ZoneMarker cx={120} cy={300} r={150}/>
          <GreenZone cx={300} cy={250} r={70}/>
          <GreenZone cx={330} cy={420} r={55} logo={20}/>
          <PowerMarker cx={70} cy={420} size={24}/>
          <PowerMarker cx={250} cy={360} size={24}/>
        </svg>
        <ZoneSummary place="Villa Morra, Asunción" active={3} planned={0} reports={6} averias={1}/>
        <div style={{ position: 'absolute', top: 112, left: 12, right: 12, zIndex: 3, background: 'rgba(127,29,29,0.92)', border: '1px solid rgba(248,113,113,0.45)', borderRadius: 12, padding: '9px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <svg width="22" height="22" viewBox="0 0 22 22" style={{ flexShrink: 0 }}><AveriaMarker cx={11} cy={11} size={20}/></svg>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Temporal: problemas en 1 zona</div>
            <div style={{ fontSize: 12, color: '#FECACA' }}>Ya volvió la luz en 2 barrios, según medios.</div>
          </div>
          <IRight size={16} color="#FECACA"/>
        </div>
        <div style={{ position: 'absolute', bottom: 16, left: 12, background: 'rgba(15,23,42,0.92)', borderRadius: 12, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6, zIndex: 3 }}>
          {[[<GZ key="g" size={16}/>, 'Volvió la luz'], [<PM key="p" size={16}/>, 'Hay luz (vecino)'], [<RZ key="r" size={16}/>, 'Zona afectada']].map(([ic, t]) => (
            <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{ic}<span style={{ fontSize: 11, color: C.text }}>{t}</span></div>
          ))}
          <span style={{ fontSize: 10, color: C.textMuted }}>+ leyenda de siempre</span>
        </div>
        <div style={{ position: 'absolute', bottom: 16, right: 16, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ width: 48, height: 48, borderRadius: 24, background: C.surface, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 16px rgba(0,0,0,0.4)' }}><INav size={20} color={C.text}/></div>
          <div style={{ height: 52, paddingInline: 18, borderRadius: 26, background: GREEN, display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 20px rgba(74,222,128,0.35)' }}>
            <IZap size={18} color="#0F172A"/><span style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}>Hay luz</span>
          </div>
          <div style={{ height: 52, paddingInline: 18, borderRadius: 26, background: C.amber, display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 20px rgba(251,191,36,0.35)' }}>
            <IWarn size={18} color="#0F172A"/><span style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}>Sin luz</span>
          </div>
        </div>
      </div>
      <BottomNav active="map"/>
    </LuzDevice>
  );

  /* 3. Marcar «acá hay luz» */
  const TemporalMark = () => (
    <LuzDevice bgColor={C.bg}>
      <AppBar/>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <DarkMap h={520} resolved="none"/>
        <svg width="393" height="520" style={{ position: 'absolute', inset: 0 }}><PowerMarker cx={196} cy={200} size={30}/></svg>
        <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.35)' }}/>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: C.surface, borderRadius: '16px 16px 0 0', padding: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Handle/>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: -6 }}>
            <PM size={40}/>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: C.text }}>¿Tenés luz acá?</div>
              <div style={{ fontSize: 13, color: C.textMid }}>Tte. Fariña y Brasil, Sajonia</div>
            </div>
          </div>
          <div style={{ fontSize: 13, color: C.textMid, lineHeight: '19px' }}>Va al mapa como «Acá hay luz», sin tu nombre. Si en 12 h nadie lo confirma, se quita solo.</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', background: 'rgba(148,163,184,0.10)', borderRadius: 10, padding: '9px 10px' }}>
            <IPlug size={15} color={C.textMid}/><span style={{ flex: 1, fontSize: 12, color: C.textMid }}>¿Podés ofrecer para cargar celulares? Contalo en el comentario.</span>
          </div>
          <div style={{ height: 44, borderRadius: 10, border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', padding: '0 12px' }}><span style={{ fontSize: 14, color: C.textMuted }}>Comentario (opcional)</span></div>
          <div style={{ height: 52, borderRadius: 12, background: GREEN, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 16, fontWeight: 700, color: '#0F172A' }}>Sí, acá hay luz</span></div>
          <div style={{ textAlign: 'center', fontSize: 14, color: C.textMuted }}>Cancelar</div>
        </div>
      </div>
    </LuzDevice>
  );

  /* 4. Tarjeta de «acá hay luz» (vecino) */
  const TemporalPointCard = () => (
    <LuzDevice bgColor={C.bg}>
      <AppBar/>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <DarkMap h={480} resolved="none"/>
        <svg width="393" height="480" style={{ position: 'absolute', inset: 0 }}>
          <rect x={196 - 18} y={150 - 18} width="36" height="36" rx="8" fill="none" stroke="#fff" strokeWidth="2"/>
          <PowerMarker cx={196} cy={150} size={28}/>
        </svg>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: C.surface, borderRadius: '16px 16px 0 0', padding: '0 16px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Handle/>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: -6 }}>
            <Chip color={GREEN} bg={GREEN_BG}>HAY LUZ</Chip><span style={{ fontSize: 12, color: C.textMuted }}>Vecinal · hace 25 min</span>
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: C.text }}>Acá hay luz</div>
            <div style={{ fontSize: 13, color: C.textMid, marginTop: 2 }}>Tte. Fariña y Brasil, Sajonia</div>
          </div>
          <div style={{ fontSize: 13, color: C.text, background: 'rgba(148,163,184,0.10)', borderRadius: 10, padding: '9px 10px' }}>«Hay luz en el almacén de la esquina, se puede cargar el celular.»</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <IClock size={13} color={C.textMuted}/><span style={{ fontSize: 12, color: C.textMuted }}>2 vecinos lo confirmaron · se quita en 11 h si nadie más lo confirma</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1, height: 44, borderRadius: 8, background: GREEN, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>Yo también tengo luz</span></div>
            <div style={{ flex: 1, height: 44, borderRadius: 8, border: '1px solid #475569', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 14, color: C.text }}>Ya no hay luz</span></div>
          </div>
        </div>
      </div>
      <BottomNav active="map"/>
    </LuzDevice>
  );

  /* 5. Tarjeta de zona verde (según medios) */
  const TemporalGreenZone = () => (
    <LuzDevice bgColor={C.bg}>
      <AppBar/>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <DarkMap h={460} resolved="none"/>
        <svg width="393" height="460" style={{ position: 'absolute', inset: 0 }}><GreenZone cx={196} cy={170} r={120} logo={26}/></svg>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: C.surface, borderRadius: '16px 16px 0 0', padding: '0 16px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Handle/>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: -6 }}>
            <Chip color={GREEN} bg={GREEN_BG}>VOLVIÓ LA LUZ</Chip><span style={{ fontSize: 12, color: C.textMuted }}>Hoy 14:20</span>
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: C.text }}>ANDE repuso el servicio en Sajonia y Barrio Obrero</div>
            <div style={{ fontSize: 13, color: C.textMid, marginTop: 2 }}>Sajonia, Asunción · la zona es aproximada</div>
          </div>
          <div style={{ fontSize: 13, color: C.textMid, lineHeight: '19px' }}>Puede haber cuadras todavía sin luz. Si no tenés, reportalo con «Sin luz».</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(148,163,184,0.10)', borderRadius: 10, padding: '9px 10px' }}>
            <INews size={15} color={C.textMid}/>
            <span style={{ flex: 1, fontSize: 12, color: C.textMid, lineHeight: '16px' }}>Por datos de una fuente externa · <b style={{ color: C.text }}>ABC Color</b>, hace 1 h</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: C.amber }}>Ver la nota <IExt size={12} color={C.amber}/></span>
          </div>
          <WhatsAppButton height={44} label="Compartir"/>
        </div>
      </div>
      <BottomNav active="map"/>
    </LuzDevice>
  );

  /* 6. Vecinal: se quita solo a las 12 h sin confirmación (recordatorio a las 10 h) */
  const TemporalReminder = () => (
    <LuzDevice bgColor={C.bg}>
      <TopBar title="Tu reporte" left={<Btn48><IBack size={22} color={C.text}/></Btn48>}/>
      <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ border: '1px solid rgba(251,191,36,0.35)', background: 'rgba(251,191,36,0.08)', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><IClock size={20} color={C.amber}/><span style={{ fontSize: 16, fontWeight: 800, color: C.text }}>¿Sigue sin luz?</span></div>
          <div style={{ fontSize: 14, color: C.textMid, lineHeight: '20px' }}>Reportaste este corte hace 10 h. Si nadie lo confirma, en 2 h se quita del mapa.</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1, height: 44, borderRadius: 10, background: C.amber, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 14, fontWeight: 800, color: '#0F172A' }}>Sí, ya volvió</span></div>
            <div style={{ flex: 1, height: 44, borderRadius: 10, border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 14, fontWeight: 700, color: C.textMid }}>Sigo sin luz</span></div>
          </div>
        </div>
        <div style={{ fontSize: 13, color: C.textMuted, lineHeight: '19px', padding: '0 2px' }}>
          Los reportes de vecinos (sin luz y hay luz) duran 12 h desde la última confirmación: otro vecino que reporta lo mismo cerca, o tu «Sigo sin luz». Así el mapa no queda con datos viejos.
        </div>
      </div>
    </LuzDevice>
  );

  Object.assign(window, { PowerMarker, GreenZone, TemporalIntro, TemporalMap, TemporalMark, TemporalPointCard, TemporalGreenZone, TemporalReminder });
})();
