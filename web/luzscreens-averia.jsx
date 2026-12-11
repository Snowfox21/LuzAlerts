// LuzAlerts — Avería con foto (cable caído, poste, transformador, árbol) y moderación
(function () {
  const AV = '#FB923C';           // naranja: avería (distinto del ámbar de «programado»)
  const AV_BG = 'rgba(251,146,60,0.14)';
  const DANGER_BG = 'rgba(239,68,68,0.10)';

  const ICam = p => <Ico {...p}><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></Ico>;
  const IZapOff = p => <Ico {...p}><polyline points="12.41 6.75 13 2 10.57 4.92"/><polyline points="18.57 12.91 21 10 15.66 10"/><polyline points="8 8 3 14 12 14 11 22 16 16"/><line x1="1" y1="1" x2="23" y2="23"/></Ico>;
  const ICable = p => <Ico {...p}><path d="M4 3v6a4 4 0 0 0 4 4h0a4 4 0 0 1 4 4v4"/><path d="M14 21c2 0 3-1 4-3s2-3 4-3"/></Ico>;
  const IPole = p => <Ico {...p}><line x1="12" y1="2" x2="12" y2="22"/><line x1="6" y1="6" x2="18" y2="6"/><line x1="8" y1="10" x2="16" y2="10"/></Ico>;
  const ITree = p => <Ico {...p}><path d="M12 22v-6"/><path d="M8 16h8l-2-4h2l-4-6-4 6h2z"/></Ico>;
  const IFlame = p => <Ico {...p}><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></Ico>;
  const IDots = p => <Ico {...p}><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></Ico>;
  const IFlag = p => <Ico {...p}><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></Ico>;
  const IX = p => <Ico {...p}><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></Ico>;
  const ICall = p => <Ico {...p}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></Ico>;
  const ITreeDown = p => <Ico {...p}><path d="M2 16h6"/><path d="M8 12v8l4-2h4l6-4-6-4h-4z"/></Ico>;
  const IShield = p => <Ico {...p}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></Ico>;

  const CATS = [
    { id: 'cable', Icon: ICable, label: 'Cable caído', sub: 'En el suelo, colgando o sobre un auto' },
    { id: 'poste', Icon: IPole, label: 'Poste caído o inclinado', sub: '' },
    { id: 'trafo', Icon: IFlame, label: 'Chispas, fuego o explosión', sub: 'En un transformador o en los cables' },
    { id: 'arbol', Icon: ITree, label: 'Árbol o rama sobre los cables', sub: '' },
    { id: 'arbol-calle', Icon: ITreeDown, label: 'Árbol caído en la calle', sub: 'Tronco o ramas que cortan el paso. Te ayudamos a avisar a la Municipalidad' },
    { id: 'otro', Icon: IDots, label: 'Otra avería', sub: '' },
  ];

  /* Foto de ejemplo: ilustraciones (no fotos reales). Hay dos por escena y en
     cada carga de la página se elige una al azar; dentro de la misma carga la
     avería muestra siempre la misma. «other»: la otra de la escena (el ejemplo
     al lado del visor no repite lo que se ve en el visor). */
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const SETS = {
    cable: ['assets/averia-cable-1.jpg', 'assets/averia-cable-2.jpg'],
    tree: ['assets/averia-arbol-1.jpg', 'assets/averia-arbol-2.jpg'],
  };
  // Proporción de cada imagen y su foco (lo que siempre tiene que verse: la
  // chispa del cable en el piso, el tronco). Las mismas cifras usa la app para
  // recortar sus archivos (mobile/src/hazards/examples.ts).
  const FOCUS = {
    'assets/averia-cable-1.jpg': { ar: 1, x: 0.58, y: 0.70 },
    'assets/averia-cable-2.jpg': { ar: 1.5, x: 0.52, y: 0.68 },
    'assets/averia-arbol-1.jpg': { ar: 1, x: 0.50, y: 0.60 },
    'assets/averia-arbol-2.jpg': { ar: 1.5, x: 0.50, y: 0.62 },
  };
  // object-position que deja el foco lo más centrado posible en un recuadro w×h.
  const focusPosition = (src, w, h) => {
    const f = FOCUS[src];
    if (!f) return '50% 50%';
    const box = w / h;
    const clamp = v => Math.min(1, Math.max(0, v));
    if (box > f.ar) {
      const vis = f.ar / box;
      return `50% ${vis >= 1 ? 50 : clamp((f.y - vis / 2) / (1 - vis)) * 100}%`;
    }
    const vis = box / f.ar;
    return `${vis >= 1 ? 50 : clamp((f.x - vis / 2) / (1 - vis)) * 100}% 50%`;
  };
  const PHOTOS = { cable: pick(SETS.cable), tree: pick(SETS.tree) };
  const OTHER = {
    cable: SETS.cable.find(x => x !== PHOTOS.cable) || PHOTOS.cable,
    tree: SETS.tree.find(x => x !== PHOTOS.tree) || PHOTOS.tree,
  };
  const DemoPhoto = ({ w = 361, h = 240, radius = 12, blurred = true, badge = true, scene = 'cable', other = false }) => (
    <div style={{ width: w, height: h, borderRadius: radius, overflow: 'hidden', position: 'relative', flexShrink: 0, background: '#1E293B' }}>
      <img src={(other ? OTHER : PHOTOS)[scene]} alt={scene === 'tree' ? 'Árbol caído en la calle' : 'Poste inclinado y cable caído en la calle'}
        style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: focusPosition((other ? OTHER : PHOTOS)[scene], w, h), display: 'block' }}/>
      {badge && blurred && (
        <div style={{ position: 'absolute', left: 8, bottom: 8, display: 'flex', alignItems: 'center', gap: 5, background: 'rgba(15,23,42,0.82)', borderRadius: 8, padding: '4px 8px' }}>
          <IShield size={12} color={C.textMid}/><span style={{ fontSize: 11, color: C.textMid, fontWeight: 600 }}>Caras y patentes tapadas</span>
        </div>
      )}
    </div>
  );

  /* Ejemplo de cómo sacar la foto, según lo elegido */
  const PhotoExample = ({ scene = 'cable' }) => (
    <div style={{ display: 'flex', gap: 12, alignItems: 'center', background: C.surface, borderRadius: 12, padding: 10 }}>
      <div style={{ position: 'relative' }}>
        <DemoPhoto w={92} h={68} radius={8} badge={false} scene={scene}/>
        <span style={{ position: 'absolute', left: 4, top: 4, background: 'rgba(15,23,42,0.85)', color: C.textMid, fontSize: 9, fontWeight: 700, letterSpacing: 0.6, borderRadius: 4, padding: '1px 5px' }}>EJEMPLO</span>
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Así sirve la foto</span>
        <span style={{ fontSize: 12, color: C.textMid, lineHeight: '16px' }}>{scene === 'tree' ? 'Desde la vereda, que se vea el árbol entero y la calle.' : 'Desde lejos, que se vea el poste o el cable y la calle.'}</span>
      </div>
    </div>
  );

  const DangerNote = ({ compact = false }) => (
    <div style={{ background: DANGER_BG, borderLeft: `4px solid ${C.red}`, borderRadius: 10, padding: compact ? '10px 12px' : '12px 14px', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <IWarn size={18} color={C.redL}/>
      <div style={{ flex: 1, fontSize: 13, color: C.text, lineHeight: '19px' }}>
        <b>No te acerques.</b> Un cable caído puede tener corriente aunque no haya luz. Si hay peligro, llamá al <b>160</b>.
      </div>
    </div>
  );

  const Primary = ({ children, icon: Icon, bg = C.amber, color = '#0F172A' }) => (
    <div style={{ height: 52, borderRadius: 12, background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
      {Icon && <Icon size={19} color={color}/>}<span style={{ fontSize: 16, fontWeight: 700, color }}>{children}</span>
    </div>
  );
  const Secondary = ({ children, icon: Icon }) => (
    <div style={{ height: 48, borderRadius: 12, border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
      {Icon && <Icon size={17} color={C.textMid}/>}<span style={{ fontSize: 15, fontWeight: 600, color: C.text }}>{children}</span>
    </div>
  );

  /* 1. Al tocar el botón del mapa: ¿qué pasa? */
  const AveriaChooser = () => (
    <LuzDevice bgColor={C.bg}>
      <div style={{ position: 'absolute', inset: 0, zIndex: 0 }}><DarkMap h={852}/></div>
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1 }}/>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 2, background: C.bg, borderRadius: '24px 24px 0 0', padding: '0 20px 28px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'center', padding: '12px 0 8px' }}><div style={{ width: 36, height: 4, borderRadius: 2, background: '#475569' }}/></div>
        <div style={{ fontSize: 22, fontWeight: 700, color: C.text }}>¿Qué pasa?</div>
        {[
          { Icon: IZapOff, color: C.redL, bg: 'rgba(239,68,68,0.14)', title: 'Se cortó la luz', sub: 'Avisá a tus vecinos que no tenés luz.' },
          { Icon: IZap, color: AV, bg: AV_BG, title: 'Veo una avería', sub: 'Cable caído, poste, chispas o un árbol sobre los cables. Con foto.' },
        ].map(o => (
          <div key={o.title} style={{ display: 'flex', alignItems: 'center', gap: 14, background: C.surface, borderRadius: 14, padding: 16 }}>
            <div style={{ width: 48, height: 48, borderRadius: 24, background: o.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><o.Icon size={24} color={o.color}/></div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: C.text }}>{o.title}</div>
              <div style={{ fontSize: 13, color: C.textMid, lineHeight: '18px', marginTop: 2 }}>{o.sub}</div>
            </div>
            <IRight size={18} color={C.textMuted}/>
          </div>
        ))}
        <div style={{ textAlign: 'center', fontSize: 14, color: C.textMuted, paddingTop: 4 }}>Cancelar</div>
      </div>
    </LuzDevice>
  );

  /* 2. ¿Qué ves? */
  const AveriaCategory = ({ selected = 'cable' }) => (
    <LuzDevice bgColor={C.bg}>
      <TopBar title="Reportar avería" left={<Btn48><IBack size={22} color={C.text}/></Btn48>}/>
      <div style={{ flex: 1, padding: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <DangerNote compact/>
        <div style={{ fontSize: 20, fontWeight: 700, color: C.text, marginTop: 2 }}>¿Qué ves?</div>
        <div style={{ background: C.surface, borderRadius: 14, overflow: 'hidden' }}>
          {CATS.map((c, i) => {
            const on = c.id === selected;
            return (
              <div key={c.id}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', background: on ? AV_BG : 'transparent' }}>
                  <c.Icon size={20} color={on ? AV : C.textMuted}/>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 15, fontWeight: on ? 700 : 500, color: C.text }}>{c.label}</div>
                    {c.sub && <div style={{ fontSize: 12, color: C.textMuted, marginTop: 1 }}>{c.sub}</div>}
                  </div>
                  <div style={{ width: 20, height: 20, borderRadius: 10, border: `2px solid ${on ? AV : '#475569'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {on && <div style={{ width: 10, height: 10, borderRadius: 5, background: AV }}/>}
                  </div>
                </div>
                {i < CATS.length - 1 && <div style={{ height: 1, background: C.border, marginLeft: 46 }}/>}
              </div>
            );
          })}
        </div>
        <PhotoExample scene={selected === 'arbol-calle' || selected === 'arbol' ? 'tree' : 'cable'}/>
        <div style={{ flex: 1 }}/>
        <Primary icon={ICam}>Sacar foto</Primary>
        <div style={{ fontSize: 12, color: C.textMuted, textAlign: 'center', lineHeight: '17px' }}>La foto se saca con la cámara de la app: así sabemos que es de acá y de ahora.</div>
      </div>
    </LuzDevice>
  );

  /* 3. Cámara */
  const AveriaCamera = () => (
    <LuzDevice bgColor="#000" time="19:42">
      <div style={{ flex: 1, position: 'relative', background: '#000' }}>
        <div style={{ position: 'absolute', top: 70, left: 0, right: 0 }}><DemoPhoto w={375} h={500} radius={0} badge={false} blurred={false}/></div>
        {/* barra superior */}
        <div style={{ position: 'absolute', top: 12, left: 12, right: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ width: 40, height: 40, borderRadius: 20, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><IX size={20} color="#fff"/></div>
          <div style={{ background: 'rgba(0,0,0,0.55)', borderRadius: 16, padding: '7px 12px', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ICable size={14} color={AV}/><span style={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>Cable caído</span>
          </div>
          <div style={{ width: 40 }}/>
        </div>
        {/* ejemplo (solo la primera vez que se abre la cámara) */}
        <div style={{ position: 'absolute', right: 12, top: 128, width: 112, background: 'rgba(15,23,42,0.9)', borderRadius: 10, padding: 6, display: 'flex', flexDirection: 'column', gap: 4, border: '1px solid rgba(255,255,255,0.15)' }}>
          <DemoPhoto w={100} h={70} radius={6} badge={false} other/>
          <span style={{ fontSize: 10, color: C.textMid, lineHeight: '13px', textAlign: 'center' }}>Ejemplo: desde lejos, con la calle</span>
        </div>
        {/* consejo */}
        <div style={{ position: 'absolute', top: 84, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <div style={{ background: 'rgba(239,68,68,0.9)', borderRadius: 10, padding: '7px 12px', display: 'flex', alignItems: 'center', gap: 6 }}>
            <IWarn size={14} color="#fff"/><span style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>Sacala desde lejos</span>
          </div>
        </div>
        {/* abajo */}
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 190, background: 'linear-gradient(transparent, rgba(0,0,0,0.85) 30%)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 26, gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,0.12)', borderRadius: 14, padding: '6px 12px' }}>
            <IPin size={14} color={C.greenL}/><span style={{ fontSize: 12, color: '#fff', fontWeight: 600 }}>Ubicación lista · ±12 m</span>
          </div>
          <div style={{ width: 74, height: 74, borderRadius: 37, border: '4px solid #fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ width: 58, height: 58, borderRadius: 29, background: '#fff' }}/>
          </div>
        </div>
      </div>
    </LuzDevice>
  );

  /* 4. Revisar y mandar */
  const AveriaReview = () => (
    <LuzDevice bgColor={C.bg} time="19:42">
      <TopBar title="Revisá tu aviso" left={<Btn48><IBack size={22} color={C.text}/></Btn48>}/>
      <div style={{ flex: 1, padding: '0 16px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <DemoPhoto w={359} h={230}/>
        <div style={{ background: C.surface, borderRadius: 12, padding: '4px 14px' }}>
          {[
            { Icon: ICable, color: AV, label: 'Cable caído', right: 'Cambiar' },
            { Icon: IPin, color: C.amber, label: 'Av. Mcal. López c/ Brasilia', sub: 'Villa Morra, Asunción · ±12 m' },
            { Icon: IClock, color: C.textMuted, label: 'Foto de hace 1 min' },
          ].map((r, i, a) => (
            <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: i < a.length - 1 ? `1px solid ${C.border}` : 'none' }}>
              <r.Icon size={18} color={r.color}/>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, color: C.text, fontWeight: 600 }}>{r.label}</div>
                {r.sub && <div style={{ fontSize: 12, color: C.textMuted }}>{r.sub}</div>}
              </div>
              {r.right && <span style={{ fontSize: 13, color: C.amber, fontWeight: 600 }}>{r.right}</span>}
            </div>
          ))}
        </div>
        <div style={{ height: 48, borderRadius: 10, border: `1px solid ${C.border}`, padding: '0 14px', display: 'flex', alignItems: 'center' }}>
          <span style={{ fontSize: 14, color: C.textMuted }}>Agregá un detalle (opcional)</span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <IShield size={15} color={C.textMuted}/>
          <span style={{ flex: 1, fontSize: 12, color: C.textMuted, lineHeight: '17px' }}>Lo revisamos antes de publicarlo. Tapamos caras y patentes, y no mostramos quién lo mandó.</span>
        </div>
        <div style={{ flex: 1 }}/>
        <Primary>Enviar para revisión</Primary>
        <Secondary icon={ICam}>Sacar otra</Secondary>
      </div>
    </LuzDevice>
  );

  /* 5. Enviado: en revisión */
  const AveriaSent = () => (
    <LuzDevice bgColor={C.bg} time="19:43">
      <div style={{ flex: 1, padding: '60px 24px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <div style={{ width: 96, height: 96, borderRadius: 48, background: AV_BG, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 24 }}><IClock size={46} color={AV}/></div>
        <div style={{ fontSize: 24, fontWeight: 700, color: C.text, marginBottom: 10 }}>Recibimos tu aviso</div>
        <div style={{ fontSize: 15, color: C.textMid, lineHeight: '22px', maxWidth: 310, marginBottom: 24 }}>Lo revisamos y, si está todo bien, lo publicamos en el mapa. Te avisamos cuando salga.</div>
        <div style={{ alignSelf: 'stretch', textAlign: 'left' }}><DangerNote compact/></div>
        <div style={{ flex: 1 }}/>
        <div style={{ alignSelf: 'stretch', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Primary>Listo</Primary>
          <Secondary icon={ICall}>Llamar al 160</Secondary>
        </div>
      </div>
    </LuzDevice>
  );

  /* Marcador de avería: cuadrado naranja con rayo (ver AveriaMarker) */
  const AvMarker = ({ cx, cy, selected = false }) => {
    const S = selected ? 28 : 24;
    return (
      <g>
        {selected && <rect x={cx - S/2 - 3} y={cy - S/2 - 3} width={S + 6} height={S + 6} rx="7" fill="none" stroke="#fff" strokeWidth="2"/>}
        <AveriaMarker cx={cx} cy={cy} size={S}/>
      </g>
    );
  };

  /* 6. Publicada: en el mapa con su tarjeta */
  const AveriaOnMap = () => (
    <LuzDevice bgColor={C.bg}>
      <div style={{ height: 60, background: C.bg, display: 'flex', alignItems: 'center', padding: '0 8px', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, padding: '0 8px' }}><IZap size={22} color={C.amber}/><span style={{ fontSize: 20, fontWeight: 700, color: C.text }}>LuzAlerts</span></div>
        <Btn48><IGear size={22} color={C.textMuted}/></Btn48>
      </div>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <DarkMap h={420} resolved="none"/>
        <svg width="393" height="420" style={{ position: 'absolute', inset: 0 }}><AvMarker cx={206} cy={124} selected/></svg>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: C.surface, borderRadius: '16px 16px 0 0', padding: '0 16px 12px' }}>
          <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0 10px' }}><div style={{ width: 36, height: 4, borderRadius: 2, background: '#475569' }}/></div>
          <div style={{ display: 'flex', gap: 12 }}>
            <DemoPhoto w={104} h={104} radius={10} badge={false}/>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span style={{ background: AV_BG, color: AV, fontSize: 11, fontWeight: 700, letterSpacing: 0.8, padding: '3px 8px', borderRadius: 6 }}>AVERÍA</span>
                <span style={{ fontSize: 12, color: C.textMuted }}>Hace 25 min</span>
              </div>
              <div style={{ fontSize: 16, fontWeight: 700, color: C.text }}>Cable caído</div>
              <div style={{ fontSize: 13, color: C.textMid, marginTop: 2 }}>Av. Mcal. López c/ Brasilia, Villa Morra</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 6 }}>
                <ICheck size={13} color={C.greenL}/><span style={{ fontSize: 12, color: C.textMuted }}>Revisado · 2 vecinos lo vieron</span>
              </div>
            </div>
          </div>
          <div style={{ marginTop: 12 }}><DangerNote compact/></div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <div style={{ flex: 1, height: 44, borderRadius: 8, background: AV, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>Yo también lo veo</span></div>
            <div style={{ flex: 1, height: 44, borderRadius: 8, border: '1px solid #475569', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}><ICall size={15} color={C.text}/><span style={{ fontSize: 14, fontWeight: 500, color: C.text }}>Llamar al 160</span></div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 10 }}>
            <IFlag size={12} color={C.textMuted}/><span style={{ fontSize: 12, color: C.textMuted }}>Reportar esta foto</span>
          </div>
        </div>
      </div>
      <BottomNav active="map"/>
    </LuzDevice>
  );


  /* ── Árbol caído en la calle: aviso a la Municipalidad por WhatsApp ── */
  const MUNI_NUMBER = '0985 853 144';
  const buildMuniMessage = ({ address, lat, lng, when }) => [
    'Buenas. Quiero reportar un árbol caído en la vía pública.',
    '',
    address ? `📍 Dirección: ${address}` : null,
    `🗺️ Ubicación: https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`,
    `🕒 Lo vi ${when}`,
    '📷 Les mando la foto.',
    '',
    '¿Me confirman si pueden pasar a retirarlo? Gracias.',
  ].filter(l => l !== null).join('\n');
  const MUNI_MSG = buildMuniMessage({ address: 'Av. Mcal. López c/ Brasilia, Villa Morra, Asunción', lat: -25.288012, lng: -57.588145, when: 'hoy a las 19:42' });

  const MuniCard = ({ copied = false }) => (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(37,211,102,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ITreeDown size={18} color="#4ADE80"/></div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>Avisá a la Municipalidad</div>
          <div style={{ fontSize: 12, color: C.textMuted }}>Servicio de limpieza · WhatsApp {MUNI_NUMBER}</div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, background: C.bg, borderRadius: 10, padding: 10 }}>
        <DemoPhoto w={64} h={64} radius={8} badge={false} blurred={false} scene="tree"/>
        <pre style={{ margin: 0, flex: 1, whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 11.5, lineHeight: '16px', color: C.textMid, maxHeight: 112, overflow: 'hidden' }}>{MUNI_MSG}</pre>
      </div>
      <div style={{ height: 46, borderRadius: 10, background: 'rgba(37,211,102,0.14)', border: '1px solid rgba(37,211,102,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <IChat size={18} color="#25D366"/><span style={{ fontSize: 15, fontWeight: 700, color: '#4ADE80' }}>Mandar por WhatsApp con la foto</span>
      </div>
      <div style={{ height: 40, borderRadius: 10, border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        {copied ? <ICheck size={15} color={C.greenL}/> : <ICopy size={15} color={C.textMid}/>}
        <span style={{ fontSize: 14, fontWeight: 600, color: copied ? C.greenL : C.text }}>{copied ? 'Copiado' : 'Copiar mensaje'}</span>
      </div>
      <div style={{ fontSize: 11, color: C.textMuted, lineHeight: '15px' }}>Lo mandás vos desde tu WhatsApp. LuzAlerts no está afiliado a la Municipalidad.</div>
    </div>
  );

  /* Enviado (árbol caído): además de la revisión, el aviso a la Municipalidad */
  const AveriaSentTree = () => (
    <LuzDevice bgColor={C.bg} time="19:43">
      <div style={{ flex: 1, padding: '24px 16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 48, height: 48, borderRadius: 24, background: AV_BG, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><IClock size={24} color={AV}/></div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 19, fontWeight: 700, color: C.text }}>Recibimos tu aviso</div>
            <div style={{ fontSize: 13, color: C.textMid, lineHeight: '18px' }}>Lo revisamos y lo publicamos en el mapa.</div>
          </div>
        </div>
        <div style={{ fontSize: 14, color: C.text, lineHeight: '20px' }}>Para que lo retiren, avisá también al servicio de limpieza de la Municipalidad:</div>
        <MuniCard/>
        <div style={{ flex: 1 }}/>
        <Primary>Listo</Primary>
      </div>
    </LuzDevice>
  );

  /* Así llega en WhatsApp: la foto y el mensaje en el chat de la Municipalidad */
  const MuniWhatsApp = () => (
    <LuzDevice bgColor="#0B141A" time="19:44">
      <div style={{ height: 56, background: '#1F2C34', display: 'flex', alignItems: 'center', gap: 10, padding: '0 12px', flexShrink: 0 }}>
        <IBack size={20} color="#E9EDEF"/>
        <div style={{ width: 34, height: 34, borderRadius: 17, background: '#2A3942', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ITreeDown size={18} color="#8696A0"/></div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: 15, fontWeight: 600, color: '#E9EDEF' }}>+595 985 853 144</span>
          <span style={{ fontSize: 11, color: '#8696A0' }}>Municipalidad · limpieza</span>
        </div>
      </div>
      <div style={{ flex: 1, padding: '14px 12px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 8 }}>
        <div style={{ alignSelf: 'flex-end', maxWidth: 290, background: '#005C4B', borderRadius: '10px 2px 10px 10px', padding: 4, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <DemoPhoto w={282} h={190} radius={8} badge={false} blurred={false} scene="tree"/>
          <pre style={{ margin: 0, padding: '2px 6px', whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 13, lineHeight: '18px', color: '#E9EDEF' }}>{MUNI_MSG}</pre>
          <span style={{ fontSize: 10, color: 'rgba(233,237,239,0.6)', alignSelf: 'flex-end', padding: '0 6px 2px' }}>19:44 ✓</span>
        </div>
      </div>
      <div style={{ height: 56, background: '#1F2C34', display: 'flex', alignItems: 'center', padding: '0 10px', gap: 8 }}>
        <div style={{ flex: 1, height: 40, borderRadius: 20, background: '#2A3942', display: 'flex', alignItems: 'center', padding: '0 14px' }}><span style={{ fontSize: 14, color: '#8696A0' }}>Mensaje</span></div>
      </div>
    </LuzDevice>
  );

  /* 7. Admin web: cola de moderación */
  const A = { bg: '#0B1220', panel: '#111A2E', line: '#22304A' };
  const QueueItem = ({ cat, place, time, active, flagged, scene }) => (
    <div style={{ display: 'flex', gap: 10, padding: 10, borderRadius: 10, background: active ? 'rgba(251,191,36,0.08)' : 'transparent', border: `1px solid ${active ? 'rgba(251,191,36,0.4)' : 'transparent'}` }}>
      <DemoPhoto w={64} h={64} radius={8} badge={false} scene={scene}/>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{cat}</span>
          <span style={{ fontSize: 11, color: C.textMuted, whiteSpace: 'nowrap' }}>{time}</span>
        </div>
        <div style={{ fontSize: 12, color: C.textMid, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{place}</div>
        {flagged && <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 4, fontSize: 11, color: C.redL }}><IFlag size={11} color={C.redL}/>{flagged}</div>}
      </div>
    </div>
  );
  const MetaRow = ({ k, v, tone }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '7px 0', borderBottom: `1px solid ${A.line}` }}>
      <span style={{ fontSize: 12, color: C.textMuted }}>{k}</span>
      <span style={{ fontSize: 12, fontWeight: 600, color: tone === 'ok' ? C.greenL : tone === 'warn' ? C.amber : C.text, textAlign: 'right' }}>{v}</span>
    </div>
  );

  const AdminQueue = () => (
    <div style={{ width: 1280, height: 800, background: A.bg, fontFamily: 'Inter, Roboto, sans-serif', display: 'flex', flexDirection: 'column', borderRadius: 12, overflow: 'hidden', border: `1px solid ${A.line}` }}>
      {/* header */}
      <div style={{ height: 56, display: 'flex', alignItems: 'center', gap: 24, padding: '0 20px', borderBottom: `1px solid ${A.line}`, background: A.panel }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><LuzLogo size={22}/><span style={{ fontSize: 16, fontWeight: 700, color: C.text }}>LuzAlerts</span><span style={{ fontSize: 13, color: C.textMuted }}>· Moderación</span></div>
        <div style={{ display: 'flex', gap: 4 }}>
          {[['Pendientes', 3, true], ['Denuncias', 1], ['Publicadas'], ['Rechazadas'], ['Estadísticas']].map(([l, n, on]) => (
            <div key={l} style={{ height: 34, padding: '0 12px', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 6, background: on ? 'rgba(251,191,36,0.12)' : 'transparent' }}>
              <span style={{ fontSize: 13, fontWeight: on ? 700 : 500, color: on ? C.amber : C.textMid }}>{l}</span>
              {n && <span style={{ fontSize: 11, fontWeight: 700, color: '#0F172A', background: l === 'Denuncias' ? C.redL : C.amber, borderRadius: 9, padding: '1px 6px' }}>{n}</span>}
            </div>
          ))}
        </div>
        <div style={{ flex: 1 }}/>
        <span style={{ fontSize: 12, color: C.textMuted }}>admin · luzalertspy@gmail.com</span>
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* cola */}
        <div style={{ width: 320, borderRight: `1px solid ${A.line}`, padding: 12, display: 'flex', flexDirection: 'column', gap: 6, background: A.panel }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, letterSpacing: 0.8, padding: '4px 6px 6px' }}>MÁS VIEJAS PRIMERO</div>
          <QueueItem cat="Cable caído" place="Av. Mcal. López c/ Brasilia, Villa Morra" time="hace 2 min" active/>
          <QueueItem cat="Árbol caído en la calle" place="Calle Pitiantuta, Sajonia" time="hace 9 min" scene="tree"/>
          <QueueItem cat="Poste inclinado" place="Ruta 2 km 14, San Lorenzo" time="hace 16 min"/>
        </div>
        {/* detalle */}
        <div style={{ flex: 1, display: 'flex', gap: 20, padding: 20, minWidth: 0 }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ background: AV_BG, color: AV, fontSize: 11, fontWeight: 700, letterSpacing: 0.8, padding: '3px 8px', borderRadius: 6 }}>AVERÍA</span>
              <span style={{ fontSize: 20, fontWeight: 700, color: C.text }}>Cable caído</span>
              <span style={{ fontSize: 13, color: C.amber, fontWeight: 600 }}>Cambiar categoría</span>
            </div>
            <DemoPhoto w={560} h={380}/>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <div style={{ height: 32, padding: '0 12px', borderRadius: 8, border: `1px solid ${A.line}`, display: 'flex', alignItems: 'center' }}><span style={{ fontSize: 12, color: C.textMid }}>Ver original</span></div>
              <div style={{ height: 32, padding: '0 12px', borderRadius: 8, border: `1px solid ${A.line}`, display: 'flex', alignItems: 'center' }}><span style={{ fontSize: 12, color: C.textMid }}>Tapar otra zona</span></div>
              <div style={{ flex: 1 }}/>
              <span style={{ fontSize: 12, color: C.textMuted }}>Comentario: «Está chispeando en la vereda»</span>
            </div>
          </div>
          <div style={{ width: 300, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ height: 150, borderRadius: 10, overflow: 'hidden', position: 'relative', border: `1px solid ${A.line}` }}>
              <div style={{ transform: 'scale(0.78)', transformOrigin: 'top left' }}><DarkMap h={200} resolved="none"/></div>
              <svg width="300" height="150" style={{ position: 'absolute', inset: 0 }}><circle cx="150" cy="75" r="22" fill={AV} opacity="0.15"/><AvMarker cx={150} cy={75}/></svg>
            </div>
            <div>
              <MetaRow k="Ubicación" v="±12 m · Villa Morra, Asunción"/>
              <MetaRow k="Foto tomada" v="19:42:10 · cámara de la app" tone="ok"/>
              <MetaRow k="Enviada" v="19:42:31"/>
              <MetaRow k="Cerca" v="3 reportes «sin luz» a 300 m" tone="ok"/>
              <MetaRow k="ANDE" v="Corte activo a 1,2 km"/>
              <MetaRow k="Quien lo mandó" v="Vecino #A1B2 · 1 publicada, 0 rechazadas"/>
            </div>
            <div style={{ flex: 1 }}/>
            <div style={{ height: 46, borderRadius: 10, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><ICheck size={18} color="#0F172A"/><span style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}>Publicar</span></div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1, height: 42, borderRadius: 10, border: `1px solid ${A.line}`, padding: '0 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><span style={{ fontSize: 13, color: C.textMid }}>No es una avería</span><IRight size={14} color={C.textMuted} style={{ transform: 'rotate(90deg)' }}/></div>
              <div style={{ height: 42, padding: '0 14px', borderRadius: 10, background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.45)', display: 'flex', alignItems: 'center' }}><span style={{ fontSize: 14, fontWeight: 700, color: C.redL }}>Rechazar</span></div>
            </div>
            <div style={{ fontSize: 11, color: C.textMuted, textAlign: 'center' }}>P publicar · R rechazar · ↓ siguiente</div>
          </div>
        </div>
      </div>
    </div>
  );

  /* 8. Admin: denuncia de una foto ya publicada */
  const AdminReport = () => (
    <div style={{ width: 1280, height: 520, background: A.bg, fontFamily: 'Inter, Roboto, sans-serif', borderRadius: 12, overflow: 'hidden', border: `1px solid ${A.line}`, display: 'flex', flexDirection: 'column' }}>
      <div style={{ height: 56, display: 'flex', alignItems: 'center', gap: 8, padding: '0 20px', borderBottom: `1px solid ${A.line}`, background: A.panel }}>
        <LuzLogo size={22}/><span style={{ fontSize: 16, fontWeight: 700, color: C.text }}>LuzAlerts</span><span style={{ fontSize: 13, color: C.textMuted }}>· Moderación · Denuncias</span>
      </div>
      <div style={{ flex: 1, display: 'flex', gap: 20, padding: 20 }}>
        <DemoPhoto w={420} h={280} scene="tree"/>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IFlag size={16} color={C.redL}/><span style={{ fontSize: 18, fontWeight: 700, color: C.text }}>2 denuncias: «Se ve mi casa»</span>
          </div>
          <div style={{ fontSize: 13, color: C.textMid }}>Árbol caído en la calle · Calle Pitiantuta, Sajonia · publicada hace 3 h · 4 vecinos lo vieron</div>
          <div style={{ fontSize: 13, color: C.textMuted, lineHeight: '19px', maxWidth: 560 }}>Mientras hay denuncias abiertas la foto sigue publicada. Con 3 denuncias se oculta sola hasta que la revises.</div>
          <div style={{ flex: 1 }}/>
          <div style={{ display: 'flex', gap: 10 }}>
            {[['Mantener', C.text, A.line, 'transparent'], ['Tapar una zona y mantener', C.text, A.line, 'transparent'], ['Quitar la foto', C.redL, 'rgba(239,68,68,0.45)', 'rgba(239,68,68,0.15)'], ['Quitar la avería', C.redL, 'rgba(239,68,68,0.45)', 'rgba(239,68,68,0.15)']].map(([l, c, b, bg]) => (
              <div key={l} style={{ height: 42, padding: '0 16px', borderRadius: 10, border: `1px solid ${b}`, background: bg, display: 'flex', alignItems: 'center' }}><span style={{ fontSize: 14, fontWeight: 600, color: c }}>{l}</span></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  /* Push al autor cuando se publica o se rechaza */
  const AveriaPushes = () => (
    <LuzDevice bgColor="#0B1020" time="19:58">
      <div style={{ flex: 1, padding: '40px 14px', display: 'flex', flexDirection: 'column', gap: 10, background: 'linear-gradient(#1A2340, #0B1020)' }}>
        <div style={{ textAlign: 'center', color: '#fff', fontSize: 64, fontWeight: 300, marginBottom: 20 }}>19:58</div>
        {[
          { t: 'Tu aviso está en el mapa', b: 'Publicamos el cable caído en Av. Mcal. López. ¡Gracias por avisar!', w: 'ahora' },
          { t: 'No publicamos tu aviso', b: 'En la foto no se ve una avería. Si sigue ahí, podés mandar otra.', w: 'ayer' },
        ].map(n => (
          <div key={n.t} style={{ background: 'rgba(51,65,85,0.85)', borderRadius: 16, padding: '12px 14px', display: 'flex', gap: 10 }}>
            <LuzLogo size={30}/>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{n.t}</span><span style={{ fontSize: 11, color: C.textMuted }}>{n.w}</span></div>
              <div style={{ fontSize: 13, color: C.textMid, lineHeight: '18px', marginTop: 2 }}>{n.b}</div>
            </div>
          </div>
        ))}
      </div>
    </LuzDevice>
  );


  /* ── Admin en el teléfono ── */

  /* Entrada oculta: 7 toques seguidos en la versión, al final de Ajustes.
     Sin pista visible; el acceso real lo da el código por correo. */
  const AdminEntrySettings = ({ loggedIn = false }) => (
    <LuzDevice bgColor={C.bg}>
      <TopBar title="Ajustes" large right={<div style={{ width: 16 }}/>}/>
      <div style={{ flex: 1, overflowY: 'hidden', paddingBottom: 16, position: 'relative' }}>
        {loggedIn && (
          <SettingSection title="Moderación">
            <SettingRow icon={IShield} iconColor={C.amber} label="Moderación" sub="3 pendientes · 1 denuncia" divider={false}
              right={<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ background: C.amber, color: '#0F172A', borderRadius: 10, fontSize: 11, fontWeight: 700, padding: '2px 7px' }}>4</span><IRight size={16} color={C.textMuted}/></div>}/>
          </SettingSection>
        )}
        <SettingSection title="Datos y privacidad">
          <SettingRow icon={IInfo} iconColor={C.textMuted} label="Mi ID anónimo" sub="#A1B2C3D4" right={<ICopy size={16} color={C.textMuted}/>}/>
          <SettingRow icon={ITrash} iconColor={C.redL} label="Eliminar mis datos" danger right={<IRight size={16} color={C.textMuted}/>}/>
          <SettingRow icon={IShare} iconColor={C.textMuted} label="Política de privacidad" divider={false} right={<IRight size={16} color={C.textMuted}/>}/>
        </SettingSection>
        <SettingSection title="Información">
          <SettingRow label="Sobre LuzAlerts" sub="v1.2.14 · Proyecto independiente" right={<IRight size={16} color={C.textMuted}/>}/>
          <SettingRow label="Reportar un problema" divider={false} right={<IRight size={16} color={C.textMuted}/>}/>
        </SettingSection>
        <div style={{ padding: '20px 16px', textAlign: 'center', position: 'relative' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 4, position: 'relative' }}>
            <IZap size={14} color={C.textMuted}/>
            <span style={{ fontSize: 13, color: '#64748B', fontWeight: 600 }}>LuzAlerts v1.2.14</span>
            {!loggedIn && <>
              <div style={{ position: 'absolute', left: '50%', top: '50%', width: 56, height: 56, marginLeft: -28, marginTop: -28, borderRadius: 28, border: '2px dashed rgba(251,191,36,0.7)' }}/>
              <div style={{ position: 'absolute', left: '100%', top: -6, marginLeft: 18, background: 'rgba(251,191,36,0.95)', color: '#0F172A', fontSize: 11, fontWeight: 800, borderRadius: 8, padding: '3px 7px', whiteSpace: 'nowrap' }}>7 toques</div>
            </>}
          </div>
          <div style={{ fontSize: 11, color: '#64748B', lineHeight: '16px' }}>Proyecto independiente. No afiliado a la ANDE.</div>
        </div>
      </div>
      <BottomNav active="settings"/>
    </LuzDevice>
  );

  /* Acceso: correo de la lista de moderadores + código de 6 dígitos */
  const AdminLoginMobile = () => (
    <LuzDevice bgColor={C.bg}>
      <TopBar title="Moderación" left={<Btn48><IBack size={22} color={C.text}/></Btn48>}/>
      <div style={{ flex: 1, padding: '8px 20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ width: 64, height: 64, borderRadius: 32, background: 'rgba(251,191,36,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><IShield size={30} color={C.amber}/></div>
        <div style={{ fontSize: 22, fontWeight: 700, color: C.text }}>Acceso de moderación</div>
        <div style={{ fontSize: 14, color: C.textMid, lineHeight: '20px' }}>Te mandamos un código al correo. Solo funciona con un correo autorizado.</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: C.textMuted, letterSpacing: 0.6, textTransform: 'uppercase' }}>Correo</span>
          <div style={{ height: 48, borderRadius: 10, border: `1px solid ${C.border}`, padding: '0 14px', display: 'flex', alignItems: 'center' }}><span style={{ fontSize: 15, color: C.text }}>luzalertspy@gmail.com</span></div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: C.textMuted, letterSpacing: 0.6, textTransform: 'uppercase' }}>Código</span>
          <div style={{ display: 'flex', gap: 8 }}>
            {['4', '8', '1', '', '', ''].map((d, i) => (
              <div key={i} style={{ flex: 1, height: 52, borderRadius: 10, border: `1.5px solid ${i === 3 ? C.amber : C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ fontSize: 22, fontWeight: 700, color: C.text }}>{d}</span>
              </div>
            ))}
          </div>
          <span style={{ fontSize: 12, color: C.textMuted }}>Vence en 10 min · <span style={{ color: C.amber, fontWeight: 600 }}>Mandar otro</span></span>
        </div>
        <div style={{ flex: 1 }}/>
        <Primary>Entrar</Primary>
        <div style={{ fontSize: 12, color: C.textMuted, textAlign: 'center', lineHeight: '17px' }}>La sesión dura 30 días en este teléfono. Podés cerrarla desde Moderación.</div>
      </div>
    </LuzDevice>
  );

  const AdminQueueMobile = () => (
    <LuzDevice bgColor={C.bg}>
      <TopBar title="Moderación" left={<Btn48><IBack size={22} color={C.text}/></Btn48>} right={<Btn48><IDots size={20} color={C.textMuted}/></Btn48>}/>
      <div style={{ display: 'flex', gap: 8, padding: '0 16px 12px' }}>
        {[['Pendientes', 3, true], ['Denuncias', 1], ['Publicadas']].map(([l, n, on]) => (
          <div key={l} style={{ height: 34, paddingInline: 14, borderRadius: 17, background: on ? C.amber : 'transparent', border: on ? 'none' : '1px solid #475569', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: on ? 700 : 400, color: on ? '#0F172A' : C.textMid }}>{l}</span>
            {n && <span style={{ fontSize: 11, fontWeight: 700, color: on ? C.amber : '#0F172A', background: on ? '#0F172A' : (l === 'Denuncias' ? C.redL : C.amber), borderRadius: 9, padding: '0 6px' }}>{n}</span>}
          </div>
        ))}
      </div>
      <div style={{ flex: 1, padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {[['Cable caído', 'Av. Mcal. López c/ Brasilia, Villa Morra', 'hace 2 min'], ['Árbol caído en la calle', 'Calle Pitiantuta, Sajonia', 'hace 9 min'], ['Poste inclinado', 'Ruta 2 km 14, San Lorenzo', 'hace 16 min']].map(([c, p, t], i) => (
          <div key={c} style={{ display: 'flex', gap: 12, background: C.surface, borderRadius: 12, padding: 10 }}>
            <DemoPhoto w={76} h={76} radius={8} badge={false} scene={i === 1 ? 'tree' : 'cable'}/>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{c}</span><span style={{ fontSize: 11, color: C.textMuted }}>{t}</span></div>
              <span style={{ fontSize: 13, color: C.textMid }}>{p}</span>
              {i === 0 && <span style={{ fontSize: 12, color: C.greenL }}>3 reportes «sin luz» a 300 m</span>}
            </div>
          </div>
        ))}
      </div>
    </LuzDevice>
  );

  const AdminDetailMobile = () => (
    <LuzDevice bgColor={C.bg}>
      <TopBar title="1 de 3" left={<Btn48><IBack size={22} color={C.text}/></Btn48>}/>
      <div style={{ flex: 1, padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ background: AV_BG, color: AV, fontSize: 11, fontWeight: 700, letterSpacing: 0.8, padding: '3px 8px', borderRadius: 6 }}>AVERÍA</span>
          <span style={{ fontSize: 18, fontWeight: 700, color: C.text, flex: 1 }}>Cable caído</span>
          <span style={{ fontSize: 13, color: C.amber, fontWeight: 600 }}>Cambiar</span>
        </div>
        <DemoPhoto w={361} h={240}/>
        <div style={{ display: 'flex', gap: 8 }}>
          {['Ver original', 'Tapar otra zona', 'Ver en el mapa'].map(l => (
            <div key={l} style={{ height: 32, paddingInline: 10, borderRadius: 8, border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center' }}><span style={{ fontSize: 12, color: C.textMid }}>{l}</span></div>
          ))}
        </div>
        <div style={{ background: C.surface, borderRadius: 12, padding: '2px 12px' }}>
          {[['Ubicación', '±12 m · Villa Morra'], ['Foto', '19:42 · cámara de la app', 'ok'], ['Cerca', '3 «sin luz» a 300 m', 'ok'], ['ANDE', 'Corte activo a 1,2 km'], ['Quien lo mandó', '#A1B2 · 1 publicada']].map(([k, v, t], i, a) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: i < a.length - 1 ? `1px solid ${C.border}` : 'none' }}>
              <span style={{ fontSize: 12, color: C.textMuted }}>{k}</span>
              <span style={{ fontSize: 12, fontWeight: 600, color: t === 'ok' ? C.greenL : C.text }}>{v}</span>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 12, color: C.textMuted }}>Comentario: «Está chispeando en la vereda»</div>
      </div>
      <div style={{ padding: '12px 16px 16px', borderTop: `1px solid ${C.border}`, background: C.bg, display: 'flex', gap: 10 }}>
        <div style={{ flex: 1, height: 50, borderRadius: 12, background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 15, fontWeight: 700, color: C.redL }}>Rechazar</span></div>
        <div style={{ flex: 1.4, height: 50, borderRadius: 12, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}><ICheck size={18} color="#0F172A"/><span style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}>Publicar</span></div>
      </div>
    </LuzDevice>
  );

  /* Rechazar: elegir el motivo (va en el aviso al autor) */
  const AdminRejectMobile = () => (
    <LuzDevice bgColor={C.bg}>
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 4 }}/>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 5, background: C.surface, borderRadius: '20px 20px 0 0', padding: '10px 20px 24px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 8 }}><div style={{ width: 36, height: 4, borderRadius: 2, background: '#475569' }}/></div>
        <span style={{ fontSize: 20, fontWeight: 700, color: C.text, marginBottom: 4 }}>¿Por qué no se publica?</span>
        {['En la foto no se ve una avería', 'La foto no se entiende', 'La ubicación no coincide', 'Ya está publicada', 'Contenido inapropiado'].map((r, i) => (
          <div key={r} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 4px', borderBottom: `1px solid ${C.border}` }}>
            <div style={{ width: 20, height: 20, borderRadius: 10, border: `2px solid ${i === 0 ? C.redL : '#475569'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i === 0 && <div style={{ width: 10, height: 10, borderRadius: 5, background: C.redL }}/>}</div>
            <span style={{ fontSize: 15, color: C.text }}>{r}</span>
          </div>
        ))}
        <div style={{ fontSize: 12, color: C.textMuted, margin: '8px 0 6px' }}>El motivo va en el aviso al autor. «Contenido inapropiado» no lo avisa y bloquea el dispositivo para avisos de avería.</div>
        <div style={{ height: 50, borderRadius: 12, background: C.red, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>Rechazar</span></div>
      </div>
    </LuzDevice>
  );

  Object.assign(window, { AveriaPhoto: DemoPhoto, AveriaChooser, AveriaCategory, AveriaCamera, AveriaReview, AveriaSent, AveriaOnMap, AveriaPushes, AdminQueue, AdminReport, AdminEntrySettings, AdminLoginMobile, AdminQueueMobile, AdminDetailMobile, AdminRejectMobile, AveriaSentTree, MuniWhatsApp, AveriaCategoryTree: () => <AveriaCategory selected="arbol-calle"/> });
})();
