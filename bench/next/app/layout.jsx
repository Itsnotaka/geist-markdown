import '../../style.css'
import '../../../app/bench/prose.css'
import 'contender.css'

export const metadata = { title: process.env.BENCH_NAME, icons: 'data:,' }

export default ({ children }) => <html lang="en"><body><main>{children}</main></body></html>
