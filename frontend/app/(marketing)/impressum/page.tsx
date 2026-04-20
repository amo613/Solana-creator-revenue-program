import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Impressum — Klout-Market",
  robots: { index: false },
};

export default function ImpressumPage() {
  return (
    <div className="min-h-screen" style={{ background: "#050507" }}>
      <div className="max-w-3xl mx-auto px-6 py-20">
        <h1 className="text-3xl font-black text-white mb-2">Impressum</h1>
        <p className="text-white/30 text-sm mb-12">Angaben gemäß § 5 TMG</p>

        <section className="space-y-10 text-white/70 text-sm leading-relaxed">

          <div className="space-y-2">
            <h2 className="text-white font-bold text-base uppercase tracking-widest text-[11px] text-white/40">Betreiber</h2>
            <p>
              [Showmi UG(haftungsbeschränkt)]<br />
              [Intzestraße 21, 12277 Berlin]<br />
              Deutschland
            </p>
          </div>

          <div className="space-y-2">
            <h2 className="text-white font-bold text-base uppercase tracking-widest text-[11px] text-white/40">Kontakt</h2>
            <p>E-Mail: [arminajdarpasic6@gmail.com]</p>
          </div>

          <div className="space-y-2">
            <h2 className="text-white font-bold text-base uppercase tracking-widest text-[11px] text-white/40">
              Verantwortlich für den Inhalt nach § 55 Abs. 2 RStV
            </h2>
            <p>
              [Showmi UG(haftungsbeschränkt)]<br />
              Anschrift wie oben
            </p>
          </div>

          <div
            className="rounded-xl p-5 text-sm"
            style={{ background: "rgba(255,200,0,0.06)", border: "1px solid rgba(255,200,0,0.15)" }}
          >
            <p className="text-yellow-400/80 font-semibold mb-1">Beta / Devnet Hinweis</p>
            <p className="text-white/50">
              Diese Plattform befindet sich im Beta-Stadium und läuft ausschließlich auf dem Solana Devnet.
              Alle Token, Shares und Transaktionen haben keinen echten Geldwert und dienen
              ausschließlich zu Demonstrations- und Testzwecken.
            </p>
          </div>

          <div className="space-y-2">
            <h2 className="text-white font-bold text-base uppercase tracking-widest text-[11px] text-white/40">
              Hinweis zu externen APIs
            </h2>
            <p>
              Diese Plattform nutzt die YouTube Data API v3 (Google LLC), die X API (X Corp.) sowie
              die TikTok Display API (TikTok Technology Limited) gemäß den jeweiligen Nutzungsbedingungen
              der Anbieter.
            </p>
          </div>

          <div className="space-y-2">
            <h2 className="text-white font-bold text-base uppercase tracking-widest text-[11px] text-white/40">
              Haftungsausschluss
            </h2>
            <p>
              Die Inhalte dieser Plattform wurden mit größtmöglicher Sorgfalt erstellt. Für die
              Richtigkeit, Vollständigkeit und Aktualität der Inhalte übernehmen wir keine Gewähr.
              Als Betreiber sind wir gemäß § 7 Abs.1 TMG für eigene Inhalte verantwortlich. Eine
              Verpflichtung zur Überwachung fremder Informationen besteht nicht.
            </p>
          </div>

        </section>

        <div className="mt-16 pt-8 border-t border-white/[0.06] flex gap-6 text-[12px] text-white/25">
          <a href="/terms" className="hover:text-white/50 transition-colors">AGB</a>
          <a href="/privacy" className="hover:text-white/50 transition-colors">Datenschutz</a>
        </div>
      </div>
    </div>
  );
}
