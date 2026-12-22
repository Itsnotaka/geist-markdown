export const metadata = { title: 'Demo: Geist Markdown', description: 'A 10 second film of the font turning raw markdown into a laid out page.' }

export default function Demo() {
  return (
    <>
      <nav className="wrap" aria-label="Main">
        <a className="name" href="/">Geist Markdown</a>
        <a href="/">Try the font</a>
      </nav>
      <main className="wrap film">
        <h1 className="hidden">Geist Markdown in 10 seconds</h1>
        <video src="/demo.mp4" poster="/demo.jpg" width={1920} height={1080} autoPlay muted loop playsInline controls
          aria-label="Raw markdown is typed. The font is applied, and each letter moves to its place in a laid out page. The box narrows and the text wraps again." />
      </main>
    </>
  )
}
