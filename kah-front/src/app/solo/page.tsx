'use client';

import React, { Suspense } from 'react';
import { SoloGame } from '@/components/SoloGame';

export default function SoloPage() {
  return (
    <Suspense fallback={null}>
      <SoloGame />
    </Suspense>
  );
}
