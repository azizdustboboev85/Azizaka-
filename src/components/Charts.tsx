import React, { useState } from 'react';
import { formatMoney, formatMonthLabel } from '../utils/format.ts';

interface MonthlyPoint {
  month: string;
  incomeUsd: number;
  expensesUsd: number;
  netCashFlowUsd: number;
}

export const MonthlyIncomeExpensesChart: React.FC<{ data: MonthlyPoint[] }> = ({ data }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(
    1000,
    ...data.flatMap((d) => [d.incomeUsd, d.expensesUsd]),
  );
  const height = 220;
  const width = 620;
  const padLeft = 56;
  const padBottom = 28;
  const padTop = 16;
  const chartW = width - padLeft - 16;
  const chartH = height - padBottom - padTop;
  const groupW = data.length > 0 ? chartW / data.length : chartW;
  const barW = Math.min(22, groupW * 0.28);

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-56 overflow-visible"
        role="img"
        aria-label="Monthly Income and Expenses Chart"
      >
        {ticks.map((t) => {
          const y = padTop + chartH * (1 - t);
          const val = maxVal * t;
          return (
            <g key={t}>
              <line
                x1={padLeft}
                x2={width - 12}
                y1={y}
                y2={y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeDasharray={t === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
              >
                {val >= 1000 ? `$${Math.round(val / 1000)}k` : `$${Math.round(val)}`}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padLeft + groupW * idx + groupW / 2;
          const incH = (d.incomeUsd / maxVal) * chartH;
          const expH = (d.expensesUsd / maxVal) * chartH;
          const isHovered = hoveredIdx === idx;

          return (
            <g
              key={d.month}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              {isHovered && (
                <rect
                  x={padLeft + groupW * idx + 4}
                  y={padTop}
                  width={groupW - 8}
                  height={chartH}
                  rx={4}
                  className="fill-slate-100/70 dark:fill-slate-800/40"
                />
              )}
              <rect
                x={cx - barW - 2}
                y={padTop + chartH - incH}
                width={barW}
                height={Math.max(2, incH)}
                rx={2}
                className="fill-[#0F294A] dark:fill-blue-500 transition-opacity duration-150"
                opacity={hoveredIdx !== null && !isHovered ? 0.45 : 1}
              />
              <rect
                x={cx + 2}
                y={padTop + chartH - expH}
                width={barW}
                height={Math.max(2, expH)}
                rx={2}
                className="fill-slate-400 dark:fill-slate-600 transition-opacity duration-150"
                opacity={hoveredIdx !== null && !isHovered ? 0.45 : 1}
              />
              <text
                x={cx}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
              >
                {formatMonthLabel(d.month)}
              </text>
            </g>
          );
        })}
      </svg>

      {hoveredIdx !== null && data[hoveredIdx] && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            {formatMonthLabel(data[hoveredIdx].month)}
          </span>
          <div className="flex items-center gap-4 font-mono tabular-nums">
            <span className="text-[#0F294A] dark:text-blue-400">
              Inflow: {formatMoney(data[hoveredIdx].incomeUsd, 'USD')}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Outflow: {formatMoney(data[hoveredIdx].expensesUsd, 'USD')}
            </span>
            <span
              className={
                data[hoveredIdx].netCashFlowUsd >= 0
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : 'text-red-600 dark:text-red-400 font-medium'
              }
            >
              Net: {formatMoney(data[hoveredIdx].netCashFlowUsd, 'USD')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export const CashFlowTrendChart: React.FC<{ data: MonthlyPoint[] }> = ({ data }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const vals = data.map((d) => d.netCashFlowUsd);
  const minVal = Math.min(0, ...vals);
  const maxVal = Math.max(1000, ...vals);
  const span = maxVal - minVal || 1;

  const width = 560;
  const height = 210;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 28;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const points = data.map((d, idx) => {
    const x =
      data.length > 1 ? padLeft + (idx / (data.length - 1)) * chartW : padLeft + chartW / 2;
    const y = padTop + chartH - ((d.netCashFlowUsd - minVal) / span) * chartH;
    return { x, y, d };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const zeroY = padTop + chartH - ((0 - minVal) / span) * chartH;
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${points[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
      : '';

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 overflow-visible"
        role="img"
        aria-label="Cash Flow Trend Chart"
      >
        <defs>
          <linearGradient id="cashflowGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1D4ED8" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        <line
          x1={padLeft}
          x2={width - padRight}
          y1={zeroY}
          y2={zeroY}
          className="stroke-slate-300 dark:stroke-slate-700"
          strokeDasharray="3 3"
        />
        <text
          x={padLeft - 8}
          y={padTop + 4}
          textAnchor="end"
          className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
        >
          {formatMoney(maxVal, 'USD', true)}
        </text>
        <text
          x={padLeft - 8}
          y={zeroY + 3}
          textAnchor="end"
          className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
        >
          $0
        </text>

        {areaPath && <path d={areaPath} fill="url(#cashflowGrad)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            className="stroke-[#1D4ED8] dark:stroke-blue-400"
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {points.map((p, idx) => (
          <g
            key={p.d.month}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            className="cursor-pointer"
          >
            <circle
              cx={p.x}
              cy={p.y}
              r={hoveredIdx === idx ? 5.5 : 3.5}
              className="fill-white dark:fill-slate-900 stroke-[#1D4ED8] dark:stroke-blue-400"
              strokeWidth={2}
            />
            <text
              x={p.x}
              y={height - 8}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
            >
              {formatMonthLabel(p.d.month)}
            </text>
          </g>
        ))}
      </svg>

      {hoveredIdx !== null && points[hoveredIdx] && (
        <div className="mt-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2 text-xs">
          <span className="text-slate-600 dark:text-slate-400">
            {formatMonthLabel(points[hoveredIdx].d.month)} Net Cash Flow
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
            {formatMoney(points[hoveredIdx].d.netCashFlowUsd, 'USD')}
          </span>
        </div>
      )}
    </div>
  );
};

export const CurrencyDistributionChart: React.FC<{
  usdSharePct: number;
  uzsSharePct: number;
  usdVolumeUsd: number;
  uzsVolumeUsd: number;
}> = ({ usdSharePct, uzsSharePct, usdVolumeUsd, uzsVolumeUsd }) => {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const usdStroke = (usdSharePct / 100) * circumference;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 140 140" className="w-36 h-36 -rotate-90">
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            strokeWidth="14"
            className="stroke-slate-200 dark:stroke-slate-800"
          />
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            strokeWidth="14"
            strokeDasharray={`${usdStroke} ${circumference}`}
            className="stroke-[#0F294A] dark:stroke-blue-500 transition-all duration-300"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {usdSharePct.toFixed(0)}%
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">USD Share</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#0F294A] dark:bg-blue-500 shrink-0" />
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">US Dollar (USD)</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {usdSharePct.toFixed(1)}% of volume
              </p>
            </div>
          </div>
          <span className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatMoney(usdVolumeUsd, 'USD')}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600 shrink-0" />
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Uzbekistani Som (UZS)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {uzsSharePct.toFixed(1)}% of volume
              </p>
            </div>
          </div>
          <span className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatMoney(uzsVolumeUsd, 'USD')} eq.
          </span>
        </div>
      </div>
    </div>
  );
};
