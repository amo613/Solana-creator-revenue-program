import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AGB — Klout-Market",
  robots: { index: false },
};

export default function TermsPage() {
  return (
    <div className="min-h-screen" style={{ background: "#050507" }}>
      <div className="max-w-3xl mx-auto px-6 py-20">
        <h1 className="text-3xl font-black text-white mb-2">Allgemeine Geschäftsbedingungen</h1>
        <p className="text-white/30 text-sm mb-12">Stand: April 2026</p>

        <div
          className="rounded-xl p-5 mb-10 text-sm"
          style={{ background: "rgba(255,200,0,0.06)", border: "1px solid rgba(255,200,0,0.15)" }}
        >
          <p className="text-yellow-400/80 font-semibold mb-1">Beta / Devnet — Kein echtes Geld</p>
          <p className="text-white/50">
            Diese Plattform läuft ausschließlich auf dem Solana Devnet. Alle Token, Shares und
            Transaktionen haben keinen echten monetären Wert. Es handelt sich um eine
            Simulations- und Demonstrationsplattform.
          </p>
        </div>

        <div className="space-y-10 text-white/70 text-sm leading-relaxed">

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §1 Geltungsbereich und Plattformbeschreibung
            </h2>
            <p>
              Diese AGB gelten für die Nutzung von Klout-Market ("Plattform") und aller
              zugehörigen Dienste. Die Plattform ermöglicht Content Creatorn (YouTuber, Streamer,
              TikToker u.a.), sich wie Unternehmen an einem simulierten Börsenmarkt zu listen.
              Nutzer können Creator-Shares als SPL-Token kaufen und handeln sowie simulierte
              Dividenden empfangen.
            </p>
            <p>
              Die Plattform befindet sich in der Beta-Phase und betreibt ausschließlich auf dem
              Solana Devnet. Alle Token, Shares und Transaktionen auf dieser Plattform haben{" "}
              <strong className="text-white/80">keinen echten Geldwert</strong> und sind
              ausschließlich zu Demonstrations- und Testzwecken bestimmt.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §2 Devnet-Hinweis
            </h2>
            <ul className="list-disc list-inside space-y-2 text-white/60">
              <li>Alle Transaktionen erfolgen auf dem Solana Devnet, einem öffentlichen Testnetzwerk ohne realen Wert.</li>
              <li>Devnet-Token (SOL, USDC-Devnet, Creator-Shares) sind wertlos und können jederzeit durch einen Netzwerk-Reset verloren gehen.</li>
              <li>Die Plattform übernimmt keine Haftung für verlorene Devnet-Token oder Datenverluste durch Devnet-Resets oder Netzwerkausfälle.</li>
              <li>Creator-Einnahmen und Dividenden auf der Plattform sind simuliert und stellen keine realen Finanztransaktionen dar.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §3 Registrierung und Nutzerkonto
            </h2>
            <ul className="list-disc list-inside space-y-2 text-white/60">
              <li>Die Authentifizierung erfolgt ausschließlich über eine Solana-Wallet-Signatur (keine E-Mail/Passwort-Kombination).</li>
              <li>Du bist eigenverantwortlich für die Sicherheit deiner Wallet, deines Private Keys und deines Seed Phrases.</li>
              <li>Pro Wallet-Adresse ist ein Creator-Profil erlaubt.</li>
              <li>Die Registrierung erfordert die Zustimmung zu diesen AGB und der Datenschutzerklärung.</li>
              <li>Die Plattform ist ausschließlich für Personen ab 18 Jahren bestimmt.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §4 Pflichten der Creator
            </h2>
            <ul className="list-disc list-inside space-y-2 text-white/60">
              <li>Creator machen wahrheitsgemäße und vollständige Angaben zu ihren Einnahmen und Metriken.</li>
              <li>Hochgeladene Einkommensnachweise (Belege) müssen echt, vollständig und unverändert sein. Das Hochladen gefälschter Dokumente ist untersagt und führt zur sofortigen Sperrung des Kontos.</li>
              <li>Creator verbinden ausschließlich Social-Media-Konten und Kanäle, die ihnen gehören. Das Verbinden fremder Kanäle ist untersagt.</li>
              <li>Creator sind für die Einhaltung der Nutzungsbedingungen der verbundenen Plattformen (YouTube, X, TikTok) selbst verantwortlich.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §5 Social-Media-Verknüpfung und Datenzugriff
            </h2>
            <p>
              Durch das Verbinden eines Social-Media-Kontos erteilst du der Plattform Lesezugriff
              auf die öffentlichen und (sofern zugestimmt) privaten Statistiken des jeweiligen Kontos:
            </p>
            <ul className="list-disc list-inside space-y-2 text-white/60 mt-2">
              <li><strong className="text-white/70">YouTube:</strong> Channel-Statistiken, Analytics-Daten (nur bei Monetarisierung und expliziter Zustimmung)</li>
              <li><strong className="text-white/70">X / Twitter:</strong> Öffentliche Profil- und Tweet-Statistiken</li>
              <li><strong className="text-white/70">TikTok:</strong> Öffentliche Profil-Statistiken (Follower, Likes, Videoanzahl)</li>
            </ul>
            <p className="mt-2">
              Du kannst diese Berechtigungen jederzeit direkt in den Einstellungen der jeweiligen
              Plattform widerrufen. Wir speichern keine Passwörter — ausschließlich verschlüsselte
              OAuth-Token.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §6 Bewertung, Valuation und IPO
            </h2>
            <ul className="list-disc list-inside space-y-2 text-white/60">
              <li>Die angezeigte Bewertung (Valuation) ist eine algorithmische Schätzung auf Basis öffentlicher Metriken und stellt keine Finanzberatung dar.</li>
              <li>Der algorithmisch berechnete IPO-Preis wird vom Plattformbetreiber manuell verifiziert — d.h. geprüft, ob die Angaben des Creators korrekt und vollständig sind. Die endgültige Preisfindung erfolgt durch den Algorithmus.</li>
              <li>Nach dem IPO werden Shares über das plattformeigene AMM (Automated Market Maker) auf dem Solana Devnet handelbar.</li>
              <li>Es gibt keinen Anspruch auf einen bestimmten IPO-Preis oder eine erfolgreiche Verifikation.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §7 Dividenden
            </h2>
            <ul className="list-disc list-inside space-y-2 text-white/60">
              <li>Dividenden werden auf Basis von verifizierten Einnahmen und Devnet-USDC simuliert.</li>
              <li>Anspruch auf Dividenden haben Nutzer, die zum Zeitpunkt des Snapshots Shares halten.</li>
              <li>Nicht eingeforderte Dividenden verfallen nach 90 Tagen und werden an den Creator zurückgegeben.</li>
              <li>Es gibt keine Garantie auf Dividendenzahlungen — diese hängen von den verifizierten Einnahmen und der Entscheidung des Creators ab.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §8 Haftungsausschluss
            </h2>
            <p>
              Die Plattform wird im Beta-Stadium "as is" und ohne Gewährleistung bereitgestellt.
              Es besteht kein Anspruch auf:
            </p>
            <ul className="list-disc list-inside space-y-1 text-white/60 mt-2">
              <li>Dauerhaften Betrieb oder Verfügbarkeit der Plattform</li>
              <li>Fehlerfreiheit des Codes oder der Berechnungen</li>
              <li>Persistenz von Devnet-Daten bei Netzwerk-Resets</li>
              <li>Richtigkeit der algorithmisch berechneten Valuations</li>
            </ul>
            <p className="mt-2">
              Der Betreiber haftet nicht für Schäden durch Datenverlust, Devnet-Resets oder
              Ausfälle der eingesetzten Drittanbieter-APIs (YouTube, X, TikTok, Helius u.a.).
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §9 Sperrung und Kündigung
            </h2>
            <p>
              Der Betreiber behält sich das Recht vor, Konten bei Verstoß gegen diese AGB
              (insbesondere bei Falschaussagen, gefälschten Belegen oder Verbinden fremder Konten)
              ohne Vorankündigung zu sperren oder zu löschen.
            </p>
            <p>
              Nutzer können ihr Konto und alle zugehörigen Daten jederzeit löschen lassen
              (Kontakt siehe Impressum).
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §10 Änderungen der AGB
            </h2>
            <p>
              Änderungen dieser AGB werden mindestens 14 Tage vor Inkrafttreten auf der Plattform
              angekündigt. Bei wesentlichen Änderungen werden aktive Nutzer per Plattform-Hinweis
              informiert. Die fortgesetzte Nutzung nach Inkrafttreten gilt als Zustimmung.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              §11 Anwendbares Recht und Gerichtsstand
            </h2>
            <p>
              Es gilt deutsches Recht unter Ausschluss des UN-Kaufrechts (CISG). Gerichtsstand
              ist, soweit gesetzlich zulässig, der Sitz des Betreibers (siehe Impressum).
            </p>
          </section>

        </div>

        <div className="mt-16 pt-8 border-t border-white/[0.06] flex gap-6 text-[12px] text-white/25">
          <a href="/privacy" className="hover:text-white/50 transition-colors">Datenschutz</a>
          <a href="/impressum" className="hover:text-white/50 transition-colors">Impressum</a>
        </div>
      </div>
    </div>
  );
}
