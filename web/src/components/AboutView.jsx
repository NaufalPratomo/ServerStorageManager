import { ExternalLink, Globe, HardDrive, Database, Network, Server } from 'lucide-react';

const PRIMARY_PORTFOLIO_URL = 'https://naufalpratomo.my.id';
const BACKUP_PORTFOLIO_URL = 'https://portofolio-naufal-pratomo.vercel.app/';

export default function AboutView({ server = null, drives = [] }) {
  const hostLabel = server?.hostname || 'Server Lokal';
  const portLabel = server?.port ? `Port ${server.port}` : 'Port lokal';
  const onlineDriveCount = drives.filter((d) => !d.offline).length;
  const driveSummary =
    drives.length > 0
      ? `${drives.length} drive (${onlineDriveCount} aktif)`
      : 'Belum ada drive';

  const infoItems = [
    {
      label: 'Nama server',
      value: hostLabel,
      icon: Server,
    },
    {
      label: 'Jaringan',
      value: `${portLabel} · LAN internal`,
      icon: Network,
    },
    {
      label: 'Penyimpanan terdeteksi',
      value: driveSummary,
      icon: HardDrive,
    },
    {
      label: 'Basis data aplikasi',
      value: 'SQLite lokal (offline)',
      icon: Database,
    },
  ];

  return (
    <div className="ssm-fade-in mx-auto w-full max-w-3xl space-y-5 py-1">
      {/* Identity Card */}
      <section className="rounded-xl border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-6 shadow-[var(--ssm-shadow-sm)] sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#3162d4]">
            <svg viewBox="0 0 32 32" className="h-14 w-14" aria-hidden="true">
              <rect width="32" height="32" rx="8" fill="#3162d4" />
              <path
                d="M8 11a2 2 0 0 1 2-2h4.2l2 2H22a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V11z"
                fill="#ffffff"
              />
            </svg>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-[var(--ssm-text)]">
                Server Storage Manager
              </h1>
              <span className="inline-flex items-center rounded-md bg-[var(--ssm-accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--ssm-accent-text)] tabular-nums">
                v1.0.0
              </span>
              <span className="inline-flex items-center rounded-md bg-[var(--ssm-surface-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--ssm-text-secondary)]">
                LAN Offline
              </span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ssm-text-secondary)]">
              Aplikasi pengelola file server lokal berbasis web untuk mengakses, mengunggah,
              mengunduh, dan merapikan penyimpanan di jaringan LAN tanpa koneksi internet.
            </p>
          </div>
        </div>
      </section>

      {/* Server Info Grid */}
      <section className="rounded-xl border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-5 shadow-[var(--ssm-shadow-sm)] sm:p-6">
        <h2 className="text-sm font-semibold text-[var(--ssm-text)]">Informasi sistem</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {infoItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="flex items-center gap-3 rounded-lg bg-[var(--ssm-canvas)] px-3.5 py-3"
              >
                <Icon className="h-4 w-4 shrink-0 text-[var(--ssm-accent)]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--ssm-text-muted)]">{item.label}</p>
                  <p className="mt-0.5 truncate text-sm font-semibold text-[var(--ssm-text)] tabular-nums">
                    {item.value}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Developer Credit Card */}
      <section className="rounded-xl border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-5 shadow-[var(--ssm-shadow-sm)] sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-bold tracking-tight text-[var(--ssm-text)]">
              Developed by Naufal Pratomo
            </h2>
            <p className="mt-1 text-sm text-[var(--ssm-text-secondary)]">
              Portfolio available via the links below.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <a
              href={PRIMARY_PORTFOLIO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--ssm-accent)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--ssm-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ssm-accent)] sm:min-h-0"
            >
              <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>naufalpratomo.my.id</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-85" aria-hidden="true" />
            </a>

            <a
              href={BACKUP_PORTFOLIO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-4 py-2 text-sm font-medium text-[var(--ssm-text)] transition-colors hover:border-[var(--ssm-accent)] hover:text-[var(--ssm-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ssm-accent)] sm:min-h-0"
            >
              <span>Backup (Vercel)</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
            </a>
          </div>
        </div>

        <p className="mt-4 border-t border-[var(--ssm-border)] pt-3.5 text-xs leading-relaxed text-[var(--ssm-text-muted)]">
          External links open in a new tab and require internet access. Use the Vercel backup if
          the primary domain is unavailable.
        </p>
      </section>
    </div>
  );
}
