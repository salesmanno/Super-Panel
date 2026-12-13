import React from 'react';

const steps = [
  { n: '01', title: 'Lag arrangementet', detail: 'Sett dato og del invitasjonen.' },
  { n: '02', title: 'Ta imot påmeldinger', detail: 'Hold oversikt over deltakerne.' },
  { n: '03', title: 'Sjekk inn deltakerne', detail: 'Gi alle en god start.' },
];

export default function SalesmanEventsBanner() {
  const logoSrc = '/__mockup/images/salesman-logo.png';

  return (
    <main
      aria-label="Salesman.no arrangementannonse"
      style={{
        width: '100%',
        height: '100%',
        aspectRatio: '1200 / 628',
        overflow: 'hidden',
        position: 'relative',
        display: 'grid',
        gridTemplateColumns: '1.04fr .96fr',
        background: '#f5f1e8',
        color: '#142e3b',
        fontFamily: "'Plus Jakarta Sans', 'Trebuchet MS', sans-serif",
        boxSizing: 'border-box',
      }}
    >
      <section
        style={{
          padding: '38px 34px 96px 54px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          position: 'relative',
          zIndex: 1,
        }}
      >
        <header style={{ display: 'flex', alignItems: 'center', gap: 17 }}>
          <img src={logoSrc} alt="Salesman.no" style={{ width: 194, height: 'auto', display: 'block' }} />
          <span style={{ width: 1, height: 29, background: '#c5c8bd' }} />
          <span style={{ fontSize: 11, letterSpacing: '.13em', fontWeight: 800, color: '#57706d', textTransform: 'uppercase' }}>
            For lag og foreninger
          </span>
        </header>

        <div style={{ maxWidth: 580, marginTop: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 15 }}>
            <span style={{ width: 26, height: 2, background: '#df7653' }} />
            <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.1em', color: '#a65b42', textTransform: 'uppercase' }}>
              Fra første påmelding til velkommen
            </span>
          </div>
          <h1 style={{
            fontFamily: "Georgia, 'Times New Roman', serif",
            fontWeight: 500,
            fontSize: 42,
            letterSpacing: '-.045em',
            lineHeight: 1.08,
            margin: '0 0 13px',
            maxWidth: 535,
          }}>
            Gjør arrangementet enklere å holde styr på.
          </h1>
          <p style={{ fontSize: 16, lineHeight: 1.5, color: '#536965', margin: 0, maxWidth: 500 }}>
            Påmelding, betaling og innsjekk samlet på ett sted.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 13, maxWidth: 600 }}>
          {steps.map((step) => (
            <div key={step.n} style={{ borderTop: '1px solid #c9cdc1', paddingTop: 12 }}>
              <div style={{ color: '#d16d4a', fontSize: 11, fontWeight: 800, letterSpacing: '.1em', marginBottom: 7 }}>{step.n}</div>
              <div style={{ fontSize: 13, lineHeight: 1.25, fontWeight: 800, color: '#193945' }}>{step.title}</div>
              <div style={{ fontSize: 11, lineHeight: 1.35, color: '#647671', marginTop: 4 }}>{step.detail}</div>
            </div>
          ))}
        </div>
      </section>

      <section
        aria-label="Oversikt over et klart arrangement"
        style={{
          padding: '36px 42px 35px 24px',
          background: '#dce7d9',
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        <div aria-hidden="true" style={{
          position: 'absolute',
          width: 430,
          height: 430,
          border: '1px solid rgba(39,79,77,.12)',
          borderRadius: '50%',
          right: -110,
          top: -128,
        }} />
        <div aria-hidden="true" style={{
          position: 'absolute',
          width: 310,
          height: 310,
          border: '1px solid rgba(39,79,77,.12)',
          borderRadius: '50%',
          right: -48,
          top: -68,
        }} />
        <div style={{
          width: '100%',
          maxWidth: 440,
          background: '#fbfaf5',
          borderRadius: 7,
          padding: '21px 23px 18px',
          boxSizing: 'border-box',
          boxShadow: '0 12px 35px rgba(35,67,63,.10)',
          transform: 'rotate(-1deg)',
          position: 'relative',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 15, borderBottom: '1px solid #e7e5dc' }}>
            <div>
              <div style={{ color: '#72837a', fontSize: 10, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase' }}>Arrangement</div>
              <div style={{ marginTop: 4, fontSize: 18, fontWeight: 800, letterSpacing: '-.03em', color: '#193945' }}>Alt på plass</div>
            </div>
            <div style={{ width: 39, height: 39, background: '#e5efe4', borderRadius: 50, display: 'grid', placeItems: 'center', color: '#456f5b', fontSize: 20, fontWeight: 700 }}>
              ✓
            </div>
          </div>

          <div style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '17px 0 15px' }}>
            <div style={{ width: 42, height: 46, border: '1px solid #d7ddd1', borderRadius: 4, overflow: 'hidden', textAlign: 'center', flexShrink: 0 }}>
              <div style={{ background: '#de7652', color: '#fffaf2', fontSize: 8, lineHeight: '15px', letterSpacing: '.08em', fontWeight: 800 }}>DATO</div>
              <div style={{ fontFamily: 'Georgia, serif', fontSize: 20, lineHeight: '29px', color: '#24424a' }}>!</div>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#193945' }}>Påmeldingene samles</div>
              <div style={{ fontSize: 11, color: '#77857b', marginTop: 3 }}>Deltakerliste og betaling på ett sted</div>
            </div>
            <div style={{ fontSize: 10, color: '#4b795e', background: '#e6efe4', borderRadius: 20, padding: '6px 9px', fontWeight: 800 }}>I orden</div>
          </div>

          <div style={{ background: '#f1f3ec', borderRadius: 5, padding: '12px 13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ color: '#718078', fontSize: 10, fontWeight: 700 }}>Når dørene åpner</div>
              <div style={{ fontSize: 12, color: '#193945', fontWeight: 800, marginTop: 3 }}>Sjekk inn på stedet</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {[0, 1, 2, 3].map((dot) => (
                <span key={dot} style={{ width: 7, height: 7, display: 'block', borderRadius: 50, background: dot === 3 ? '#d5ddd4' : '#6b9472' }} />
              ))}
            </div>
          </div>

          <div style={{ marginTop: 15, paddingTop: 13, borderTop: '1px solid #e7e5dc', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 8, height: 8, background: '#df7653', borderRadius: 50 }} />
              <span style={{ color: '#536965', fontSize: 11, fontWeight: 700 }}>19 arrangementer i drift</span>
            </div>
            <span style={{ color: '#8a978c', fontSize: 10, fontWeight: 700, letterSpacing: '.05em' }}>SALESMAN.NO</span>
          </div>
        </div>
        <div style={{
          position: 'absolute',
          right: 38,
          bottom: 31,
          fontSize: 10,
          color: '#58736d',
          letterSpacing: '.14em',
          fontWeight: 800,
          textTransform: 'uppercase',
        }}>
          Klar for å ønske velkommen
        </div>
      </section>

      <footer style={{
        position: 'absolute',
        left: 0,
        bottom: 0,
        zIndex: 2,
        width: '54%',
        boxSizing: 'border-box',
        padding: '15px 54px 17px',
        background: '#173b47',
        display: 'flex',
        alignItems: 'center',
        gap: 18,
      }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, background: '#df7652', color: '#fffaf2', padding: '11px 16px', borderRadius: 3, fontSize: 13, fontWeight: 800, whiteSpace: 'nowrap' }}>
          Se Salesman.no <span aria-hidden="true">→</span>
        </span>
        <span style={{ color: '#e4ede3', fontSize: 12, fontWeight: 600 }}>For et enklere arrangørarbeid.</span>
      </footer>
    </main>
  );
}
