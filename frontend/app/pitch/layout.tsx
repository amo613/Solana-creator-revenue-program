import { Epilogue, Space_Grotesk } from 'next/font/google'
import type { ReactNode } from 'react'

const epilogue = Epilogue({
  subsets: ['latin'],
  weight: ['400', '700', '900'],
  variable: '--font-epilogue',
  display: 'swap',
})

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-space',
  display: 'swap',
})

export default function PitchLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`${epilogue.variable} ${spaceGrotesk.variable}`}>
      {children}
    </div>
  )
}
