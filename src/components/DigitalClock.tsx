import React, { useState, useEffect } from 'react';
import { MaterialIcon } from '@/components/ui/material-icon';

const DigitalClock = () => {
  const [time, setTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const timeString = time.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Colombo',
    hour12: true,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const dateString = time.toLocaleDateString('en-US', {
    timeZone: 'Asia/Colombo',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const [clockPart, periodPart] = timeString.split(' ');

  return (
    <div className="flex flex-col gap-2 p-4 sm:p-5 rounded-2xl bg-surface-container/80 border border-border/70">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
          <MaterialIcon name="schedule" size={16} filled />
          Sri Lanka Time (SLST)
        </span>
        <span className="inline-flex h-2 w-2 rounded-full bg-success animate-pulse" />
      </div>
      <div className="font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
        {clockPart}
        <span className="text-base sm:text-lg ml-1.5 font-sans font-semibold text-primary">
          {periodPart}
        </span>
      </div>
      <div className="text-xs sm:text-sm text-muted-foreground">{dateString}</div>
    </div>
  );
};

export default DigitalClock;
