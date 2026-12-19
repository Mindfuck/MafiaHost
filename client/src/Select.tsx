import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from 'react'
import { ChevronDown } from 'lucide-react'

// A native picker keeps keyboard, screen reader and mobile behavior. Its
// single-line display cannot wrap, so mirror the selected label underneath.
export function Select(props: ComponentPropsWithoutRef<'select'>) {
  const picker = useRef<HTMLSelectElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (label.current) label.current.textContent = picker.current?.selectedOptions[0]?.label ?? ''
  })
  return (
    <span className="select-field">
      <span aria-hidden="true" ref={label} />
      <ChevronDown aria-hidden="true" />
      <select ref={picker} {...props} />
    </span>
  )
}
