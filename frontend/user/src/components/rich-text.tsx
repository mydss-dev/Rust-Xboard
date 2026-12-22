import { createElement, useMemo, type ReactNode } from 'react'
const allowed = new Set(['p','div','span','ul','ol','li','strong','b','em','i','u','br','h1','h2','h3','h4','blockquote','hr','pre','code','a'])
const omitted = new Set(['script','style','iframe','object','embed','svg','math','form','input','button','textarea'])
function renderNode(node: Node, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (!(node instanceof Element)) return null
  const tag = node.tagName.toLowerCase()
  if (omitted.has(tag)) return null
  const children = Array.from(node.childNodes).map((child,index)=>renderNode(child,key+'-'+index))
  if (!allowed.has(tag)) return children
  if (tag === 'a') {
    const href = node.getAttribute('href') ?? ''
    if (!/^https?:\/\//i.test(href)) return children
    return createElement('a',{key,href,target:'_blank',rel:'noopener noreferrer'},children)
  }
  return createElement(/^h[1-4]$/.test(tag)?'h3':tag,{key},...children)
}
export function RichText({content}:{content:string}) {
  const nodes=useMemo(()=>{
    if(!/<[a-z][\s\S]*>/i.test(content))return <p className='whitespace-pre-wrap'>{content}</p>
    const parsed=new DOMParser().parseFromString(content,'text/html')
    return Array.from(parsed.body.childNodes).map((node,index)=>renderNode(node,String(index)))
  },[content])
  return <div className='service-rich-text'>{nodes}</div>
}
