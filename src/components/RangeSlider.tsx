import React from 'react';

interface RangeSliderProps extends React.InputHTMLAttributes<HTMLInputElement> {
  min: number | string;
  max: number | string;
  value: number | string;
}

/**
 * Styled range slider whose track fills blue on the left up to the thumb position.
 */
export const RangeSlider: React.FC<RangeSliderProps> = ({
  min,
  max,
  value,
  style,
  className = '',
  ...rest
}) => {
  const numMin = Number(min);
  const numMax = Number(max);
  const numVal = Number(value);
  const span = numMax - numMin;
  const pct = span > 0 ? Math.max(0, Math.min(100, ((numVal - numMin) / span) * 100)) : 0;

  return (
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      className={className}
      style={{
        ...style,
        ['--range-progress' as string]: `${pct}%`,
      }}
      {...rest}
    />
  );
};
