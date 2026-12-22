import { useState } from 'react'
import { Layers } from 'lucide-react'
import { siteBrand } from '@/app/runtime-config'

export function BrandMark() {
  const { logo } = siteBrand()
  const [failed, setFailed] = useState(false)
  return (
    <div className={`brand-mark${logo && !failed ? ' brand-mark-image' : ''}`}>
      {logo && !failed ? (
        <img
          src={logo}
          alt=""
          className="h-full w-full object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <Layers size={19} />
      )}
    </div>
  )
}
