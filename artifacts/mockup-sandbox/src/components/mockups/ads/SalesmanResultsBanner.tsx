import React from 'react';

const METRICS = [
  {
    value: '145 000+ kr',
    label: 'Håndtert i felles hovedbok',
    sub: '419 gjennomførte betalinger via Vipps, faktura og kontant',
  },
  {
    value: '1 500+',
    label: 'Automatiske utsendelser',
    sub: 'Bekreftelser, kvitteringer og oppfølging sendt uten manuelt arbeid',
  },
  {
    value: '11 moduler',
    label: 'Samlet i én portal',
    sub: 'Arrangementer, medlemskap, utleie, timebestilling, e-post og økonomi',
  },
  {
    value: '180+ medlemmer',
    label: 'Og 19 arrangementer i drift',
    sub: 'Sanntidsoversikt over deltakere, fornyelser og kundeverdi (LTV)',
  },
];

const BENEFITS = [
  {
    title: 'Vipps, faktura og kontant i én hovedbok',
    detail: 'Slutt på regneark og manuell avstemming mellom systemer.',
  },
  {
    title: 'Automatiske bekreftelser og e-post',
    detail: 'Kunder og medlemmer får riktig informasjon i det øyeblikket de handler.',
  },
  {
    title: 'Sanntidsoversikt over kundeverdi (LTV)',
    detail: 'Se toppkunder, fornyelser og ubetalte poster samlet på sekunder.',
  },
];

export default function SalesmanResultsBanner() {
  const baseUrl = import.meta.env.BASE_URL.replace(/\/$/, '');
  const logoSrc = `${baseUrl}/images/salesman-logo.png`;

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        minWidth: '960px',
        minHeight: '520px',
        backgroundColor: '#F5F8FC',
        color: '#0D2C4D',
        fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, sans-serif",
        display: 'grid',
        gridTemplateColumns: '1.18fr 0.82fr',
        boxSizing: 'border-box',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      {/* Left: Brand, Headline, Concrete Benefits, CTA */}
      <div
        style={{
          padding: '44px 48px 40px 52px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#FFFFFF',
          borderRight: '1px solid #DCE6F2',
        }}
      >
        <div>
          {/* Top bar with real Salesman logo + category pill */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '16px',
              marginBottom: '26px',
            }}
          >
            <img
              src={logoSrc}
              alt="Salesman.no"
              style={{
                height: '52px',
                width: 'auto',
                objectFit: 'contain',
                display: 'block',
              }}
            />
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '999px',
                backgroundColor: '#EAF2FA',
                color: '#1A4573',
                fontSize: '11px',
                fontWeight: 700,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
              }}
            >
              Norsk alt-i-ett-portal
            </span>
          </div>

          {/* Headline */}
          <h1
            style={{
              margin: '0 0 12px',
              fontSize: '38px',
              lineHeight: 1.12,
              fontWeight: 800,
              letterSpacing: '-0.025em',
              color: '#0D2C4D',
              maxWidth: '580px',
            }}
          >
            Én portal for salg, medlemmer og arrangementer.
          </h1>
          <p
            style={{
              margin: '0 0 26px',
              fontSize: '16px',
              lineHeight: 1.48,
              color: '#3B5773',
              maxWidth: '540px',
            }}
          >
            Samle drift, betaling og kundeoppfølging på ett sted — bygget for norske bedrifter,
            klubber og foreninger som vil bruke tiden på kundene, ikke administrasjon.
          </p>

          {/* Concrete benefits */}
          <div style={{ display: 'grid', gap: '12px' }}>
            {BENEFITS.map((item) => (
              <div
                key={item.title}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    flex: '0 0 22px',
                    width: '22px',
                    height: '22px',
                    borderRadius: '6px',
                    backgroundColor: '#E6F5EC',
                    color: '#146C43',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    fontSize: '13px',
                    marginTop: '2px',
                  }}
                >
                  ✓
                </span>
                <div>
                  <div
                    style={{
                      fontSize: '14.5px',
                      fontWeight: 700,
                      color: '#0D2C4D',
                      lineHeight: 1.3,
                    }}
                  >
                    {item.title}
                  </div>
                  <div
                    style={{
                      fontSize: '13px',
                      color: '#4B6580',
                      lineHeight: 1.38,
                      marginTop: '2px',
                    }}
                  >
                    {item.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Left-aligned CTA row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '18px',
            marginTop: '24px',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '13px 22px',
              borderRadius: '10px',
              backgroundColor: '#0D2C4D',
              color: '#FFFFFF',
              fontSize: '15px',
              fontWeight: 700,
              letterSpacing: '-0.01em',
            }}
          >
            Prøv Salesman.no
            <span aria-hidden="true">→</span>
          </span>
          <span
            style={{
              fontSize: '13px',
              fontWeight: 600,
              color: '#3B5773',
            }}
          >
            salesman.no · Klar på minutter
          </span>
        </div>
      </div>

      {/* Right: Anonymized Live Results Panel */}
      <div
        style={{
          padding: '40px 42px 34px',
          backgroundColor: '#0D2C4D',
          color: '#FFFFFF',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '20px',
            }}
          >
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: '#8FBCE6',
              }}
            >
              Dokumenterte plattformtall
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '11px',
                fontWeight: 600,
                color: '#A7F3D0',
                backgroundColor: '#133C5E',
                padding: '4px 10px',
                borderRadius: '999px',
              }}
            >
              <span
                style={{
                  width: '7px',
                  height: '7px',
                  borderRadius: '50%',
                  backgroundColor: '#34D399',
                  display: 'inline-block',
                }}
              />
              100 % anonymisert
            </span>
          </div>

          <div style={{ display: 'grid', gap: '12px' }}>
            {METRICS.map((m) => (
              <div
                key={m.label}
                style={{
                  backgroundColor: '#14395F',
                  border: '1px solid #224E7A',
                  borderRadius: '12px',
                  padding: '14px 16px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: '10px',
                  }}
                >
                  <span
                    style={{
                      fontSize: '24px',
                      fontWeight: 800,
                      letterSpacing: '-0.02em',
                      color: '#FFFFFF',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {m.value}
                  </span>
                  <span
                    style={{
                      fontSize: '12.5px',
                      fontWeight: 700,
                      color: '#9CC7F0',
                      textAlign: 'right',
                    }}
                  >
                    {m.label}
                  </span>
                </div>
                <div
                  style={{
                    marginTop: '4px',
                    fontSize: '12px',
                    lineHeight: 1.35,
                    color: '#C7DCF0',
                  }}
                >
                  {m.sub}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div
          style={{
            marginTop: '16px',
            paddingTop: '12px',
            borderTop: '1px solid #1E4770',
            fontSize: '11px',
            lineHeight: 1.4,
            color: '#9AB8D6',
          }}
        >
          Aggregerte resultattall på tvers av plattformen — helt uten personopplysninger eller
          kundedata.
        </div>
      </div>
    </div>
  );
}
