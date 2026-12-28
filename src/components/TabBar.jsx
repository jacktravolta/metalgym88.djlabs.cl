import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { effectiveRoutine } from '../lib/history.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import Icon from './Icon.jsx'
import ThemeToggle from './ThemeToggle.jsx'
import CreditsChip from './CreditsChip.jsx'

// The rail (desktop) carries its own History and Settings entries; the phone bar
// doesn't. Which entry is lit depends on the layout, so the viewport decides —
// without this, /history would light both Stats and History on desktop.
function useWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(min-width:1000px)').matches)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(min-width:1000px)')
    const on = e => setWide(e.matches)
    setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

export default function TabBar({ onStart }) {
  const nav = useNavigate()
  const loc = useLocation()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const isGuest = useStore(s => s.isGuest())
  const wide = useWide()
  const isAuthed = user || isGuest
  const cur = loc.pathname.split('/')[1] || 'home'
  const [mecagoOpen, setMecagoOpen] = useState(false)
  const [mecagoRutaOpen, setMecagoRutaOpen] = useState(false)
  // Baño Cercano avisa cuando abre su modal de ruta: ocultamos la X exterior
  // para no mostrar dos cierres a la vez.
  useEffect(() => {
    const onMessage = (ev) => {
      if (ev.origin !== window.location.origin) return
      const data = ev.data
      if (!data || data.source !== 'mecago') return
      setMecagoRutaOpen(!!data.modalRuta)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
  const on = k => {
    if (cur === k) return true
    // History and Settings have their own entries in the rail; on the phone they
    // are reached from Stats and Home, which stay lit instead.
    if (cur === 'history') return !wide && k === 'stats'
    if (cur === 'settings') return !wide && k === 'home'
    return false
  }

  const startWorkout = () => {
    if (!isAuthed) return
    if (!S.active) {
      const r = effectiveRoutine(S, todayISO())
      if (r && r.ex.length) { onStart(r.id); return }
    }
    nav('/workout')
  }
  const Tab = ({ k, icon, to, label, className = '' }) => (
    <button className={(on(k) ? 'on ' : '') + className} onClick={() => nav(to)}>
      <Icon name={icon} /><span>{label}</span>
    </button>
  )

  return (
    <nav id="tabbar">
      {/* The official badge next to the name: the rail shows the brand, not
          just a name. The image is decorative — the wordmark names it. */}
      <div className="rail-brand">
        <img className="rail-logo" src="logo.png" alt="" width={24} height={24} />
        <span>metalgym88</span>
        {/* Desktop chrome only — the phone bar keeps its five items exactly.
            It sits inside the brand row, which the phone layout hides. */}
        <ThemeToggle className="rail-only" />
      </div>
      {/* The credit balance, always visible: on the rail it sits under the
          brand, on the phone it is the last item of the bottom bar. */}
      <div className="rail-credits"><CreditsChip /></div>
      <Tab k="home" icon="house" to="/home" label={t('Home')} />
      <Tab k="plan" icon="calendar" to="/plan" label={t('Plan')} />
      {isAuthed && (
        <button className={'start' + (S.active ? ' rec' : '')} onClick={startWorkout}>
          <span className="cir"><Icon name={S.active ? 'play' : 'dumbbell'} /></span>
          <span>{S.active ? t('Resume') : t('Start')}</span>
        </button>
      )}
      <button
        type="button"
        className="mecago-tab"
        onClick={() => { setMecagoRutaOpen(false); setMecagoOpen(true) }}
        title={t('Baño cercano — MeCago')}
        aria-label={t('Baño cercano — MeCago')}
      >
        <svg className="mecago-tab-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <rect x="2" y="2" width="20" height="20" rx="4.6" fill="#1e88e5" />
          <circle cx="8.2" cy="6.9" r="1.65" fill="#fff" />
          <rect x="6.3" y="9" width="3.8" height="4.8" rx="1.2" fill="#fff" />
          <rect x="6.5" y="13.1" width="1.4" height="4.5" rx=".7" fill="#fff" />
          <rect x="8.5" y="13.1" width="1.4" height="4.5" rx=".7" fill="#fff" />
          <circle cx="15.8" cy="6.9" r="1.65" fill="#fff" />
          <path d="M15.8 9 12.9 15.1h5.8z" fill="#fff" />
          <rect x="14.6" y="15.1" width="1.2" height="2.7" rx=".6" fill="#fff" />
          <rect x="15.9" y="15.1" width="1.2" height="2.7" rx=".6" fill="#fff" />
          <rect x="11.75" y="4" width="0.6" height="16" rx=".3" fill="rgba(255,255,255,.55)" />
        </svg>
        <span className="mecago-tab-label">{t('Public toilets')}</span>
      </button>
      <Tab k="stats" icon="chart" to="/stats" label={t('Stats')} />
      <Tab k="library" icon="list" to="/library" label={t('Exercises')} />
      <Tab className="rail-only rail-end" k="history" icon="history" to="/history" label={t('History')} />
      <Tab className="rail-only" k="settings" icon="gear" to="/settings" label={t('Settings')} />
      <CreditsChip className="phone-credits" />

      {/* Mecago — baño cercano, abre en un modal sobre la app */}
      {mecagoOpen && (
        <div className="mecago-modal" role="dialog" aria-modal="true" aria-label="MeCago">
          <div className="mecago-panel">
            {!mecagoRutaOpen && (
              <button className="mecago-close" onClick={() => setMecagoOpen(false)}>✕</button>
            )}
            <iframe src="/mecago/" title="MeCago" allow="geolocation" />
          </div>
        </div>
      )}
    </nav>
  )
}
