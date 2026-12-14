import { AppShell, matchRoute, navigate, useAuth, useRoute, type NavItem } from '@proappstore/sdk'
import { SignInButton, UpdateNotice } from '@proappstore/sdk/ui'
import { app, REQUEST } from './api'
import { Link, Section } from './components'
import { Browse, Saved } from './pages/Browse'
import { ListingPage } from './pages/Listing'
import { MyRequests, Inbox } from './pages/Requests'
import { OwnerDashboard, ListingForm } from './pages/Owner'
import { Conversations, Thread } from './pages/Messages'
import { Settings } from './pages/Settings'

/** The main navigation. Signed out, only browsing is public, so only the first item shows. */
const NAV: NavItem[] = [
  { label: 'Browse', href: '/' },
  { label: 'Saved', href: '/saved' },
  { label: REQUEST.plural[0]!.toUpperCase() + REQUEST.plural.slice(1), href: '/requests' },
  { label: 'Inbox', href: '/inbox' },
  { label: 'My listings', href: '/mine' },
  { label: 'Messages', href: '/messages' },
  { label: 'Settings', href: '/settings' },
]

export default function App() {
  const { user } = useAuth(app)
  return (
    <>
      <AppShell app={app} appName="APPNAME" branding="app" access="local" providers={['github']} nav={user ? NAV : NAV.slice(0, 1)} onNavigate={navigate}>
        <Screens />
      </AppShell>
      <UpdateNotice />
    </>
  )
}

function Screens() {
  const { path } = useRoute()
  const { user, loading } = useAuth(app)
  if (loading) return <p className="p-8 text-sm text-[var(--muted)]">Loading…</p>

  // Public: these two read only through the public catalogue actions.
  if (path === '/') return <Browse />
  const listing = matchRoute('/listing/:id', path)
  if (listing) return <ListingPage key={listing.id} id={listing.id} />

  // Everything below needs an account.
  if (!user) return <SignInFirst />
  if (path === '/saved') return <Saved />
  if (path === '/requests') return <MyRequests />
  if (path === '/inbox') return <Inbox />
  if (path === '/mine') return <OwnerDashboard />
  if (path === '/mine/new') return <ListingForm />
  const edit = matchRoute('/mine/:id/edit', path)
  if (edit) return <ListingForm key={edit.id} id={edit.id} />
  if (path === '/messages') return <Conversations />
  const thread = matchRoute('/messages/:listingId/:otherId', path)
  if (thread) return <Thread key={path} listingId={thread.listingId} otherId={thread.otherId} />
  if (path === '/settings') return <Settings />
  return <Section title="Page not found"><Link href="/" className="text-[var(--accent)] underline">Browse listings</Link></Section>
}

function SignInFirst() {
  return (
    <Section title="Sign in to continue">
      <p className="mb-4 text-sm text-[var(--muted)]">Saving, {REQUEST.plural}, messages and your own listings need an account.</p>
      <SignInButton app={app} />
    </Section>
  )
}
