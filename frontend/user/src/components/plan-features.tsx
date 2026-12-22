import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { RichText } from '@/components/rich-text'

export function PlanFeatures({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false)
  const features = useMemo(() => {
    const parsed = new DOMParser().parseFromString(content, 'text/html')
    parsed.querySelectorAll('script,style,iframe,object,embed').forEach(node => node.remove())
    // Mixed descriptions may contain important paragraphs outside their lists.
    if ([...parsed.body.childNodes].some(node => node.nodeType === Node.TEXT_NODE ? !!node.textContent?.trim() : node instanceof Element && !['LI', 'UL', 'OL'].includes(node.tagName))) return []
    return [...parsed.querySelectorAll('li')]
      .filter(node => !node.parentElement?.closest('li'))
      .map(node => node.innerHTML)
      .filter(item => item.trim())
  }, [content])
  if (!features.length) return <div className='plan-features'><RichText content={content}/></div>
  return <div className='plan-features'>
    <ul className='plan-feature-list'>{(expanded ? features : features.slice(0, 4)).map((feature, index) => <li key={index}><RichText content={feature}/></li>)}</ul>
    {features.length > 4 && <button type='button' className='plan-features-toggle' aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? '收起说明' : `展开其余 ${features.length - 4} 条`}<ChevronDown className={'size-3.5 ' + (expanded ? 'rotate-180' : '')}/></button>}
  </div>
}
