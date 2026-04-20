import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Datenschutzerklärung — Klout-Market",
  robots: { index: false },
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen" style={{ background: "#050507" }}>
      <div className="max-w-3xl mx-auto px-6 py-20">
        <h1 className="text-3xl font-black text-white mb-2">Datenschutzerklärung</h1>
        <p className="text-white/30 text-sm mb-12">Stand: April 2026</p>
        <p className="text-white/50 text-sm mb-10">Diese Datenschutzerklärung gilt für Klout-Market (klout.online), eine Plattform zur Investition in Creator-Shares.</p>

        <div className="space-y-12 text-white/70 text-sm leading-relaxed">

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              1. Verantwortlicher
            </h2>
            <p>
              Verantwortlicher im Sinne der DSGVO ist der Plattformbetreiber (Angaben siehe{" "}
              <a href="/impressum" className="text-cyan-400/70 hover:text-cyan-300 transition-colors">Impressum</a>).
            </p>
            <p>
              Diese Plattform befindet sich im Beta-Stadium (Solana Devnet) und verarbeitet
              ausschließlich Testdaten ohne echten Geldwert.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              2. Welche Daten wir erheben
            </h2>

            <div className="space-y-4">
              <div>
                <p className="text-white/50 font-semibold mb-1">Beim Verbinden einer Solana-Wallet:</p>
                <ul className="list-disc list-inside space-y-1 text-white/60">
                  <li>Öffentliche Wallet-Adresse (kein Private Key, kein Seed Phrase — diese verlassen niemals deinen Browser)</li>
                  <li>Kryptographische Signatur zur Authentifizierung</li>
                </ul>
              </div>

              <div>
                <p className="text-white/50 font-semibold mb-1">Beim Verbinden von YouTube (Google OAuth):</p>
                <ul className="list-disc list-inside space-y-1 text-white/60">
                  <li>YouTube-Kanal-ID, Kanalname, Profilbild</li>
                  <li>Öffentliche Kanalstatistiken: Abonnentenzahl, Videoanzahl, Views, Likes, Kommentare</li>
                  <li>YouTube Analytics (nur bei monetarisierten Kanälen): geschätzte Werbeeinnahmen, RPM, CPM, Watch Time (90-Tage-Fenster)</li>
                  <li>OAuth Access Token und Refresh Token (AES-256 verschlüsselt gespeichert)</li>
                </ul>
              </div>

              <div>
                <p className="text-white/50 font-semibold mb-1">Beim Verbinden von X / Twitter (OAuth 2.0):</p>
                <ul className="list-disc list-inside space-y-1 text-white/60">
                  <li>X-Nutzername (@Handle), Anzeigename, Profilbild</li>
                  <li>Follower-Anzahl, Follower/Following-Verhältnis</li>
                  <li>Öffentliche Tweet-Statistiken der letzten Posts: Impressions, Likes, Retweets, Replies</li>
                  <li>OAuth Access Token und Refresh Token (AES-256 verschlüsselt gespeichert)</li>
                </ul>
              </div>

              <div>
                <p className="text-white/50 font-semibold mb-1">Beim Verbinden von TikTok (TikTok Display API):</p>
                <ul className="list-disc list-inside space-y-1 text-white/60">
                  <li>TikTok Open-ID (plattformseitige User-ID), Anzeigename, @Handle, Profilbild</li>
                  <li>Follower-Anzahl, Gesamtlikes (Heart Count), Videoanzahl</li>
                  <li>OAuth Access Token und Refresh Token (AES-256 verschlüsselt gespeichert)</li>
                </ul>
              </div>

              <div>
                <p className="text-white/50 font-semibold mb-1">Beim Nutzen des öffentlichen Valuation Tools (Landing Page):</p>
                <ul className="list-disc list-inside space-y-1 text-white/60">
                  <li>Eingegebener Handle oder URL (wird nicht dauerhaft gespeichert, nur für die Abfrage verwendet)</li>
                  <li>Bei TikTok: Apify scrapt öffentlich verfügbare Profil- und Videodaten (keine Anmeldung oder Token erforderlich)</li>
                </ul>
              </div>

              <div>
                <p className="text-white/50 font-semibold mb-1">Bei Revenue-Deklaration (Creator):</p>
                <ul className="list-disc list-inside space-y-1 text-white/60">
                  <li>Selbst angegebene monatliche Einnahmen (Betrag in USD)</li>
                  <li>Optional hochgeladene Belege (PDFs, Bilder) — gespeichert in Cloudflare R2</li>
                </ul>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              3. Zweck der Datenverarbeitung
            </h2>
            <ul className="list-disc list-inside space-y-1 text-white/60">
              <li>Algorithmische Bewertung (Valuation) von Content Creatorn</li>
              <li>Anzeige von Metriken und Statistiken für andere Plattformnutzer (Investoren)</li>
              <li>Tägliche automatische Aktualisierung von Plattform-Statistiken</li>
              <li>Simulation von IPOs, Share-Handel und Dividendenausschüttungen auf dem Solana Devnet</li>
              <li>Admin-seitige manuelle Verifikation von Einkommensnachweisen</li>
            </ul>
            <p>
              Rechtsgrundlage ist Art. 6 Abs. 1 lit. a DSGVO (Einwilligung durch aktive Nutzung und
              Verbindung der Social-Media-Konten) sowie lit. b (Vertragserfüllung).
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              4. Drittanbieter und eingesetzte Dienste
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className="text-left py-2 pr-4 text-white/40 font-semibold">Dienst</th>
                    <th className="text-left py-2 pr-4 text-white/40 font-semibold">Zweck</th>
                    <th className="text-left py-2 text-white/40 font-semibold">Datenschutz</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {[
                    ["Google / YouTube Data API v3", "Channel-Statistiken & Analytics", "policies.google.com/privacy"],
                    ["X Corp. / Twitter API v2", "Follower- & Tweet-Daten", "x.com/privacy"],
                    ["TikTok Display API", "Follower- & Videodaten", "tiktok.com/legal/privacy-policy"],
                    ["Apify", "Öffentliches TikTok-Scraping (Valuation Tool)", "apify.com/privacy-policy"],
                    ["Neon.tech", "PostgreSQL Datenbank (EU-Region)", "neon.tech/privacy-policy"],
                    ["Cloudflare R2", "Datei-Uploads (Profilbilder, Belege)", "cloudflare.com/privacypolicy"],
                    ["Helius / Alchemy", "Solana RPC-Zugang", "helius.dev/privacy-policy"],
                    ["Railway", "Frontend & Backend Hosting", "railway.app/legal/privacy"],
                  ].map(([service, purpose, link]) => (
                    <tr key={service}>
                      <td className="py-2.5 pr-4 text-white/60">{service}</td>
                      <td className="py-2.5 pr-4 text-white/50">{purpose}</td>
                      <td className="py-2.5">
                        <a
                          href={`https://${link}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-cyan-400/50 hover:text-cyan-300 transition-colors"
                        >
                          {link}
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              5. Speicherdauer
            </h2>
            <p>
              Daten werden gespeichert, solange dein Creator-Profil aktiv ist. Du kannst jederzeit die
              Löschung deines Kontos und aller zugehörigen Daten beantragen (Kontakt siehe Impressum).
            </p>
            <p>
              OAuth-Token (YouTube, X, TikTok) werden bei Widerruf der Berechtigung in den
              Einstellungen der jeweiligen Plattform automatisch ungültig. Wir empfehlen, nach
              Löschung des Kontos auch die App-Berechtigungen in den Drittanbieter-Einstellungen
              zu entziehen.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              6. Deine Rechte (DSGVO)
            </h2>
            <p>Du hast das Recht auf:</p>
            <ul className="list-disc list-inside space-y-1 text-white/60">
              <li><span className="text-white/70">Auskunft</span> über gespeicherte Daten (Art. 15 DSGVO)</li>
              <li><span className="text-white/70">Berichtigung</span> unrichtiger Daten (Art. 16 DSGVO)</li>
              <li><span className="text-white/70">Löschung</span> deiner Daten (Art. 17 DSGVO)</li>
              <li><span className="text-white/70">Einschränkung</span> der Verarbeitung (Art. 18 DSGVO)</li>
              <li><span className="text-white/70">Datenübertragbarkeit</span> (Art. 20 DSGVO)</li>
              <li><span className="text-white/70">Widerspruch</span> gegen die Verarbeitung (Art. 21 DSGVO)</li>
            </ul>
            <p>
              Anfragen richtest du an die E-Mail-Adresse im{" "}
              <a href="/impressum" className="text-cyan-400/70 hover:text-cyan-300 transition-colors">Impressum</a>.
              Du hast außerdem das Recht, eine Beschwerde bei der zuständigen Datenschutzbehörde einzureichen.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              7. Cookies und Tracking
            </h2>
            <p>
              Wir verwenden keine Tracking-Cookies und keine Analytics-Dienste (kein Google Analytics,
              kein Meta Pixel, kein Hotjar). Session-relevante Daten werden ausschließlich für die
              Authentifizierung per Wallet-Signatur genutzt.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              8. Minderjährigenschutz
            </h2>
            <p>
              Die Plattform richtet sich ausschließlich an Personen ab 18 Jahren. Wir erheben wissentlich
              keine Daten von Minderjährigen.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-white font-bold uppercase tracking-widest text-[11px] text-white/40">
              9. YouTube-spezifischer Hinweis
            </h2>
            <p>
              Die Nutzung der YouTube Data API erfolgt gemäß den{" "}
              <a href="https://developers.google.com/youtube/terms/api-services-terms-of-service" target="_blank" rel="noopener noreferrer" className="text-cyan-400/70 hover:text-cyan-300 transition-colors">
                YouTube API Services Terms of Service
              </a>
              . Durch das Verbinden deines YouTube-Kanals stimmst du außerdem der{" "}
              <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="text-cyan-400/70 hover:text-cyan-300 transition-colors">
                Google Datenschutzerklärung
              </a>{" "}
              zu. Du kannst den Zugriff jederzeit über die{" "}
              <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-cyan-400/70 hover:text-cyan-300 transition-colors">
                Google Sicherheitseinstellungen
              </a>{" "}
              widerrufen.
            </p>
          </section>

        </div>

        <div className="mt-16 pt-8 border-t border-white/[0.06] flex gap-6 text-[12px] text-white/25">
          <a href="/terms" className="hover:text-white/50 transition-colors">AGB</a>
          <a href="/impressum" className="hover:text-white/50 transition-colors">Impressum</a>
        </div>
      </div>
    </div>
  );
}
