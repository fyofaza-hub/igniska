'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { MultiplayerRoom } from '@/components/MultiplayerRoom';

export default function RoomPage() {
  const params = useParams<{ pin: string }>();
  const pin = params?.pin ?? '';

  return <MultiplayerRoom pin={pin} />;
}
