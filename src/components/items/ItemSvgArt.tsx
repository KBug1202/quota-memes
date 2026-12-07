import React from 'react';
import { DEFAULT_SELECTED_ITEM_ID } from '../../data/defaultItems';
import type { DefaultItemId } from '../../types/models';

const VALID_DEFAULT_IDS = new Set<DefaultItemId>([
  'su-57',
  't90m-tank',
  'brass-bullet',
  'rtx-5090',
  'ram-ddr5-16gb',
  'xbox-5',
  'mercedes-benz',
  'gta-6',
  'quan-huy',
  'valorant-vp',
  'robux',
  'primogem',
  'vbucks',
  'pubg-uc',
  'pho-viet',
  'mi-hao-hao',
]);

export function getItemImagePath(svgId?: DefaultItemId | string): string {
  const safeId =
    svgId && VALID_DEFAULT_IDS.has(svgId as DefaultItemId)
      ? (svgId as DefaultItemId)
      : DEFAULT_SELECTED_ITEM_ID;
  return `./items/${safeId}.png`;
}

export interface ItemSvgArtProps {
  svgId: DefaultItemId;
  size?: number | string;
  className?: string;
  title?: string;
}

export const ItemSvgArt: React.FC<ItemSvgArtProps> = ({
  svgId,
  size = 56,
  className = '',
  title,
}) => {
  const src = getItemImagePath(svgId);
  return (
    <img
      src={src}
      alt={title ?? svgId}
      width={size}
      height={size}
      className={`object-contain select-none ${className}`.trim()}
      draggable={false}
    />
  );
};
