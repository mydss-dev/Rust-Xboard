import { useLocation } from 'react-router-dom'
import { isRootPage } from '@/lib/app-navigation'
import { useIsMobile } from '@/hooks/use-mobile'
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()
  const isMobile=useIsMobile()
  const {pathname}=useLocation()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      {...props}
      position={isMobile?"bottom-center":props.position??"top-right"}
      mobileOffset={{bottom:isRootPage(pathname)?"calc(69px + env(safe-area-inset-bottom))":"calc(16px + env(safe-area-inset-bottom))",left:16,right:16}}
    />
  )
}

export { Toaster }
