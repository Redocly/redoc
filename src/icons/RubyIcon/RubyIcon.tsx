import { styled } from 'styled-components';

import { useUniqueSvgIds } from '@redocly/theme/core/hooks/use-unique-svg-ids';

const Icon = () => {
  const uid = useUniqueSvgIds();
  const id = (name: string): string => uid(name);

  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 10 10" fill="none">
      <g clipPath="url(#clip0_6351_16623)">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M7.74747 6.58131L2.03809 9.97151L9.43066 9.46987L10 2.01562L7.74747 6.58131Z"
          fill={`url(#${id('paint0_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M9.4423 9.46549L8.8069 5.07999L7.07617 7.36535L9.4423 9.46549Z"
          fill={`url(#${id('paint1_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M9.45103 9.46503L4.79606 9.09961L2.0625 9.96222L9.45103 9.46503Z"
          fill={`url(#${id('paint2_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M2.06988 9.96392L3.23275 6.1543L0.673828 6.70146L2.06988 9.96392Z"
          fill={`url(#${id('paint3_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M7.07647 7.37869L6.00647 3.1875L2.94434 6.05784L7.07647 7.37869Z"
          fill={`url(#${id('paint4_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M9.75724 3.24496L6.86268 0.880859L6.05664 3.48672L9.75724 3.24496Z"
          fill={`url(#${id('paint5_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M8.40341 0.0380086L6.701 0.978805L5.62695 0.0253906L8.40341 0.0380086Z"
          fill={`url(#${id('paint6_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M0 7.97912L0.713168 6.67845L0.136274 5.12897L0 7.97912Z"
          fill={`url(#${id('paint7_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M0.0976562 5.08L0.678083 6.72639L3.20016 6.16055L6.07959 3.48453L6.89218 0.903447L5.61267 0L3.43733 0.814112C2.75197 1.45157 1.42204 2.71286 1.37409 2.73659C1.32665 2.76081 0.49588 4.33099 0.0976562 5.08Z"
          fill="white"
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M2.13575 2.1231C3.62114 0.650327 5.53604 -0.219808 6.27091 0.521624C7.00533 1.26306 6.2265 3.0649 4.74111 4.53717C3.25572 6.00943 1.36454 6.92752 0.630172 6.18609C-0.104699 5.44516 0.65036 3.59536 2.13575 2.1231Z"
          fill={`url(#${id('paint8_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M2.06934 9.96236L3.22312 6.14062L7.05495 7.37163C5.6695 8.67078 4.12859 9.76905 2.06934 9.96236Z"
          fill={`url(#${id('paint9_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M6.08496 3.47728L7.06866 7.37371C8.22598 6.15683 9.26469 4.8486 9.7734 3.23047L6.08496 3.47728Z"
          fill={`url(#${id('paint10_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M9.76328 3.25002C10.157 2.06191 10.2478 0.357474 8.39141 0.0410156L6.86816 0.882382L9.76328 3.25002Z"
          fill={`url(#${id('paint11_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M0 7.96238C0.0545097 9.92326 1.46924 9.95249 2.07187 9.9697L0.679857 6.71875L0 7.96238Z"
          fill="#9E1209"
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M6.08984 3.48401C6.97916 4.03062 8.77147 5.12839 8.80781 5.14858C8.86428 5.18037 9.58053 3.94078 9.74305 3.24023L6.08984 3.48401Z"
          fill={`url(#${id('paint12_radial_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M3.22168 6.14062L4.7641 9.11645C5.67613 8.62182 6.39031 8.01919 7.04442 7.37365L3.22168 6.14062Z"
          fill={`url(#${id('paint13_radial_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M0.673622 6.72331L0.455078 9.32564C0.867434 9.8889 1.43474 9.93786 2.0298 9.89395C1.59928 8.82243 0.739235 6.6799 0.673622 6.72331Z"
          fill={`url(#${id('paint14_linear_6351_16623')})`}
        />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M6.85938 0.889009L9.92352 1.31903C9.76 0.626051 9.2578 0.17887 8.4018 0.0390625L6.85938 0.889009Z"
          fill={`url(#${id('paint15_linear_6351_16623')})`}
        />
      </g>
      <defs>
        <linearGradient
          id={id('paint0_linear_6351_16623')}
          x1="8.78586"
          y1="10.8784"
          x2="6.67627"
          y2="7.15383"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#FB7655" />
          <stop offset="0.41" stopColor="#E42B1E" />
          <stop offset="0.99" stopColor="#990000" />
          <stop offset="1" stopColor="#990000" />
        </linearGradient>
        <linearGradient
          id={id('paint1_linear_6351_16623')}
          x1="9.83628"
          y1="7.75033"
          x2="7.11749"
          y2="5.92586"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#871101" />
          <stop offset="0.99" stopColor="#911209" />
          <stop offset="1" stopColor="#911209" />
        </linearGradient>
        <linearGradient
          id={id('paint2_linear_6351_16623')}
          x1="7.66112"
          y1="10.9916"
          x2="4.94241"
          y2="9.16714"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#871101" />
          <stop offset="0.99" stopColor="#911209" />
          <stop offset="1" stopColor="#911209" />
        </linearGradient>
        <linearGradient
          id={id('paint3_linear_6351_16623')}
          x1="1.95361"
          y1="6.4299"
          x2="2.37508"
          y2="9.16906"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="white" />
          <stop offset="0.23" stopColor="#E57252" />
          <stop offset="0.46" stopColor="#DE3B20" />
          <stop offset="0.99" stopColor="#A60003" />
          <stop offset="1" stopColor="#A60003" />
        </linearGradient>
        <linearGradient
          id={id('paint4_linear_6351_16623')}
          x1="4.85231"
          y1="3.87267"
          x2="5.00761"
          y2="6.66815"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="white" />
          <stop offset="0.23" stopColor="#E4714E" />
          <stop offset="0.56" stopColor="#BE1A0D" />
          <stop offset="0.99" stopColor="#A80D00" />
          <stop offset="1" stopColor="#A80D00" />
        </linearGradient>
        <linearGradient
          id={id('paint5_linear_6351_16623')}
          x1="7.42458"
          y1="1.28721"
          x2="7.88948"
          y2="3.2907"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="white" />
          <stop offset="0.18" stopColor="#E46342" />
          <stop offset="0.4" stopColor="#C82410" />
          <stop offset="0.99" stopColor="#A80D00" />
          <stop offset="1" stopColor="#A80D00" />
        </linearGradient>
        <linearGradient
          id={id('paint6_linear_6351_16623')}
          x1="6.00479"
          y1="0.581667"
          x2="8.00815"
          y2="-0.420014"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="white" />
          <stop offset="0.54" stopColor="#C81F11" />
          <stop offset="0.99" stopColor="#BF0905" />
          <stop offset="1" stopColor="#BF0905" />
        </linearGradient>
        <linearGradient
          id={id('paint7_linear_6351_16623')}
          x1="0.197007"
          y1="5.73133"
          x2="0.361894"
          y2="7.38217"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="white" />
          <stop offset="0.31" stopColor="#DE4024" />
          <stop offset="0.99" stopColor="#BF190B" />
          <stop offset="1" stopColor="#BF190B" />
        </linearGradient>
        <linearGradient
          id={id('paint8_linear_6351_16623')}
          x1="-0.936764"
          y1="7.82917"
          x2="6.81425"
          y2="-0.141038"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#BD0012" />
          <stop offset="0.07" stopColor="white" />
          <stop offset="0.17" stopColor="white" />
          <stop offset="0.27" stopColor="#C82F1C" />
          <stop offset="0.33" stopColor="#820C01" />
          <stop offset="0.46" stopColor="#A31601" />
          <stop offset="0.72" stopColor="#B31301" />
          <stop offset="0.99" stopColor="#E82609" />
          <stop offset="1" stopColor="#E82609" />
        </linearGradient>
        <linearGradient
          id={id('paint9_linear_6351_16623')}
          x1="5.00048"
          y1="8.63258"
          x2="2.6658"
          y2="8.05637"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#8C0C01" />
          <stop offset="0.54" stopColor="#990C00" />
          <stop offset="0.99" stopColor="#A80D0E" />
          <stop offset="1" stopColor="#A80D0E" />
        </linearGradient>
        <linearGradient
          id={id('paint10_linear_6351_16623')}
          x1="9.01061"
          y1="5.83051"
          x2="6.93656"
          y2="3.9716"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#7E110B" />
          <stop offset="0.99" stopColor="#9E0C00" />
          <stop offset="1" stopColor="#9E0C00" />
        </linearGradient>
        <linearGradient
          id={id('paint11_linear_6351_16623')}
          x1="9.77255"
          y1="2.41961"
          x2="8.73942"
          y2="1.31512"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#79130D" />
          <stop offset="0.99" stopColor="#9E120B" />
          <stop offset="1" stopColor="#9E120B" />
        </linearGradient>
        <radialGradient
          id={id('paint12_radial_6351_16623')}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(7.2589 4.00782) scale(2.54164 2.54164)"
        >
          <stop stopColor="#A80D00" />
          <stop offset="0.99" stopColor="#7E0E08" />
          <stop offset="1" stopColor="#7E0E08" />
        </radialGradient>
        <radialGradient
          id={id('paint13_radial_6351_16623')}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(3.73964 7.35654) scale(3.37878)"
        >
          <stop stopColor="#A30C00" />
          <stop offset="0.99" stopColor="#800E08" />
          <stop offset="1" stopColor="#800E08" />
        </radialGradient>
        <linearGradient
          id={id('paint14_linear_6351_16623')}
          x1="1.3459"
          y1="9.96087"
          x2="0.503971"
          y2="7.10447"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#8B2114" />
          <stop offset="0.43" stopColor="#9E100A" />
          <stop offset="0.99" stopColor="#B3100C" />
          <stop offset="1" stopColor="#B3100C" />
        </linearGradient>
        <linearGradient
          id={id('paint15_linear_6351_16623')}
          x1="7.80527"
          y1="0.494718"
          x2="9.69282"
          y2="1.32791"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#B31000" />
          <stop offset="0.44" stopColor="#910F08" />
          <stop offset="0.99" stopColor="#791C12" />
          <stop offset="1" stopColor="#791C12" />
        </linearGradient>
        <clipPath id="clip0_6351_16623">
          <rect width="10" height="9.97224" fill="white" />
        </clipPath>
      </defs>
    </svg>
  );
};

export const RubyIcon = styled(Icon)({
  dataComponentName: 'icons/RubyIcon',
});
