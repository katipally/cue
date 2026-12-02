'use client'

import { Progress as ProgressPrimitive } from '@base-ui/react/progress'
import type React from 'react'
import { cn } from '../lib/cn'

export function Progress({ className, children, ...props }: ProgressPrimitive.Root.Props): React.ReactElement {
  return (
    <ProgressPrimitive.Root className={cn('flex w-full flex-col gap-2', className)} data-slot="progress" {...props}>
      {children ? (
        children
      ) : (
        <ProgressTrack>
          <ProgressIndicator />
        </ProgressTrack>
      )}
    </ProgressPrimitive.Root>
  )
}

export function ProgressTrack({ className, ...props }: ProgressPrimitive.Track.Props): React.ReactElement {
  return (
    <ProgressPrimitive.Track
      className={cn('block h-1.5 w-full overflow-hidden rounded-full bg-input', className)}
      data-slot="progress-track"
      {...props}
    />
  )
}

export function ProgressIndicator({ className, ...props }: ProgressPrimitive.Indicator.Props): React.ReactElement {
  return (
    <ProgressPrimitive.Indicator
      className={cn('bg-primary transition-all duration-slow', className)}
      data-slot="progress-indicator"
      {...props}
    />
  )
}

