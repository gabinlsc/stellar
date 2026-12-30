import type { ReactNode } from 'react';

/** Bande horizontale d'une planète de rayon 80, entre deux hauteurs. */
function band(a: number, b: number): string {
  const x = (y: number) => Math.sqrt(6400 - y * y).toFixed(1);
  return `M-${x(a)} ${a}H${x(a)}A80 80 0 0 1 ${x(b)} ${b}H-${x(b)}A80 80 0 0 1-${x(a)} ${a}Z`;
}
const Shade = () => (
  <path
    fill="#0B1230"
    fillOpacity=".26"
    d="M28-74.900A80 80 0 1 1-40 69.300A112 112 0 0 0 28-74.900Z"
  />
);
const Ball = ({ fill, children }: { fill: string; children?: ReactNode }) => (
  <>
    <circle r="80" fill={fill} />
    {children}
    <Shade />
  </>
);

const Earth = () => (
  <Ball fill="#3C8FC4">
    <path
      fill="#6FB36A"
      d="M-58-55C-30-74-4-70 2-54C6-40-14-38-18-24C-22-10-44-8-52-20C-60-32-68-40-58-55ZM-20 6C0-4 22 6 20 24C18 44 0 52-6 70C-14 72-22 60-22 44C-22 30-36 18-20 6ZM36-46C54-50 68-34 74-18C76-2 60 6 48-4C36-14 24-38 36-46Z"
    />
    <path fill="#F4FAFB" d="M-34-78A80 80 0 0 1 34-78 Q0-62-34-73Z" />
  </Ball>
);

const Tower = () => (
  <>
    <path
      fill="none"
      stroke="#D9553B"
      strokeWidth="5"
      d="M20 72V-82H46V72M20-82 46-51M46-51 20-20M20-20 46 11M46 11 20 42M20 42 46 72M20-51H46M20-20H46M20 11H46M20 42H46M20-68H-12V-40"
    />
    <path fill="#25352B" d="M-62 72H66V86H-62Z" />
  </>
);

/** Dessin de chaque étape du voyage, centré dans un carré de 200. */
const ART: Record<string, ReactNode> = {
  soleil: (
    <>
      <circle r="92" fill="#F6B53F" fillOpacity=".3" />
      <circle r="78" fill="#F9C64F" />
    </>
  ),
  tour: <Tower />,
  sol: (
    <>
      <path fill="#2C5F85" d="M-100-100H100V100H-100Z" />
      <path fill="#3F6E48" d="M-100 62Q0 40 100 62V100H-100Z" />
      <g transform="translate(-24 14) scale(.8)">
        <Tower />
      </g>
    </>
  ),
  atmosphere: <Earth />,
  iss: (
    <g transform="rotate(-14)">
      <path fill="#C9D3DC" d="M-88-4H88V4H-88Z" />
      <path
        fill="#E2A13B"
        d="M-90-46H-74V-8H-90ZM-70-46H-54V-8H-70ZM-90 8H-74V46H-90ZM-70 8H-54V46H-70ZM54-46H70V-8H54ZM74-46H90V-8H74ZM54 8H70V46H54ZM74 8H90V46H74Z"
      />
      <path fill="#F3F1E7" d="M-14-34H14V34H-14ZM-34-10H34V10H-34Z" />
      <path fill="#8FA2B3" d="M-14-16H14V-10H-14ZM-14 10H14V16H-14Z" />
    </g>
  ),
  geo: (
    <>
      <g transform="translate(-14 14) scale(.78)">
        <Earth />
      </g>
      <g transform="translate(64 -62) rotate(24)">
        <path fill="#E2A13B" d="M-34-7H-11V7H-34ZM11-7H34V7H11Z" />
        <path fill="#F3F1E7" d="M-9-11H9V11H-9Z" />
        <path fill="#C9D3DC" d="M-11 0H-9M9 0H11" />
      </g>
    </>
  ),
  lune: (
    <Ball fill="#D8D6CC">
      <g fill="#B9B6AA">
        <circle cx="-30" cy="-26" r="20" />
        <circle cx="24" cy="12" r="26" />
        <circle cx="-26" cy="38" r="12" />
        <circle cx="26" cy="-46" r="10" />
        <circle cx="-56" cy="12" r="8" />
      </g>
    </Ball>
  ),
  mars: (
    <Ball fill="#D2603A">
      <path
        fill="#A84427"
        d="M-70-20C-44-34-20-10 6-18C30-26 50-8 72-14C74 4 52 14 26 8C2 2-26 22-50 10C-62 4-74-6-70-20Z"
      />
      <path fill="#A84427" d="M-30 44C-10 36 14 48 34 42C30 58 0 62-30 44Z" />
      <path fill="#F8EDE4" d="M-26-75.700A80 80 0 0 1 26-75.700Q0-64-26-75.700Z" />
    </Ball>
  ),
  asteroides: (
    <>
      <path fill="#A08D7B" d="M-62-8L-38-44 4-52 38-30 44 8 18 40-26 44-56 24Z" />
      <path fill="#7E6D5E" d="M44 8L18 40-26 44-56 24-20 26 14 4 38-30Z" />
      <circle cx="-20" cy="-18" r="11" fill="#7E6D5E" />
      <path fill="#A08D7B" d="M56-66L76-76 90-60 80-44 60-48ZM-92 56L-74 46-62 60-74 76-90 72Z" />
      <path fill="#8B7969" d="M62 50L82 44 92 60 78 74 60 68ZM-84-66L-70-72-62-60-74-52Z" />
    </>
  ),
  jupiter: (
    <Ball fill="#E9D2AC">
      <path fill="#C98A5C" d={band(-48, -30)} />
      <path fill="#B8714A" d={band(-14, 4)} />
      <path fill="#D6A778" d={band(22, 36)} />
      <path fill="#C98A5C" d={band(54, 64)} />
      <ellipse cx="22" cy="22" rx="19" ry="11" fill="#C24E34" />
    </Ball>
  ),
  saturne: (
    <g transform="rotate(-18)">
      <path
        fill="none"
        stroke="#B99B66"
        strokeWidth="11"
        d="M-51-12A92 24 0 0 1-92 0M51-12A92 24 0 0 1 92 0"
      />
      <g transform="scale(.66)">
        <Ball fill="#EBCB88">
          <path fill="#D4AC63" d={band(-44, -22)} />
          <path fill="#D4AC63" d={band(26, 46)} />
        </Ball>
      </g>
      <path fill="none" stroke="#DCC08A" strokeWidth="11" d="M-92 0A92 24 0 0 0 92 0" />
    </g>
  ),
  uranus: (
    <g transform="rotate(12)">
      <ellipse rx="17" ry="96" fill="none" stroke="#7DA9B5" strokeWidth="4" />
      <g transform="scale(.8)">
        <Ball fill="#A6DDDF" />
      </g>
      <path fill="none" stroke="#D3EEEE" strokeWidth="4" d="M0-96A17 96 0 0 0 0 96" />
    </g>
  ),
  neptune: (
    <Ball fill="#3E66D0">
      <path fill="#5C84E6" d={band(-34, -24)} />
      <ellipse cx="-16" cy="10" rx="24" ry="12" fill="#2B4BA6" />
      <path
        fill="none"
        stroke="#E8EFFC"
        strokeWidth="5"
        strokeLinecap="round"
        d="M-34 34H4M14 40H34"
      />
    </Ball>
  ),
  pluton: (
    <Ball fill="#CDB296">
      <path fill="#8E6B55" d={band(-20, 10)} />
      <path
        fill="#F6EBDC"
        d="M8 52C-26 30-34 8-22-8C-12-20 4-16 8-2C14-16 34-18 42-6C52 10 38 34 8 52Z"
      />
    </Ball>
  ),
  heliopause: (
    <>
      <circle cx="-66" cy="34" r="13" fill="#F9C64F" />
      <g fill="none" strokeLinecap="round">
        <path stroke="#F28A4B" strokeWidth="11" d="M4-78A132 132 0 0 1 34 92" />
        <path stroke="#C2527A" strokeWidth="8" d="M34-88A150 150 0 0 1 62 92" />
        <path stroke="#6C5BB5" strokeWidth="5" d="M62-92A170 170 0 0 1 86 90" />
      </g>
    </>
  ),
  voyager: (
    <g transform="rotate(-10)">
      <path
        fill="none"
        stroke="#C9D3DC"
        strokeWidth="4"
        d="M10 10 88 62M-10 12-82 52M-8 14-60 84"
      />
      <path fill="#5B6B7C" d="M-88 46H-66V62H-88ZM74 54 90 48 96 64 80 72Z" />
      <path fill="#8FA2B3" d="M-26-2H26V22H-26Z" />
      <circle cx="0" cy="10" r="10" fill="#E9B949" />
      <circle cx="0" cy="10" r="3" fill="#8A5F16" />
      <path fill="#F3F1E7" d="M-62-52Q0 26 62-52Q0-70-62-52Z" />
      <path fill="#C9D3DC" d="M-62-52Q0-34 62-52Q0-70-62-52Z" />
      <path stroke="#F3F1E7" strokeWidth="4" d="M0-46V-82" />
      <circle cx="0" cy="-84" r="6" fill="#FF7A45" />
    </g>
  ),
};

/** Une étape du voyage. Décoratif : le nom est toujours écrit à côté. */
export function Planet({ id, className }: { id: string; className?: string }) {
  return (
    <svg viewBox="-100 -100 200 200" className={className} aria-hidden focusable="false">
      {ART[id === 'ceres' ? 'asteroides' : id] ?? ART.sol}
    </svg>
  );
}

export const hasPlanet = (id: string): boolean => id === 'ceres' || id in ART;
