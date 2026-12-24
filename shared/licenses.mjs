export const LICENSES = [
  {
    id: 'CC0-1.0',
    short: 'CC0',
    name: 'Creative Commons Zero 1.0',
    url: 'https://creativecommons.org/publicdomain/zero/1.0/',
  },
  {
    id: 'CC-BY-4.0',
    short: 'CC BY 4.0',
    name: 'Creative Commons Attribution 4.0',
    url: 'https://creativecommons.org/licenses/by/4.0/',
  },
  {
    id: 'CC-BY-SA-4.0',
    short: 'CC BY-SA 4.0',
    name: 'Creative Commons Attribution-ShareAlike 4.0',
    url: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
  {
    id: 'CC-BY-NC-4.0',
    short: 'CC BY-NC 4.0',
    name: 'Creative Commons Attribution-NonCommercial 4.0',
    url: 'https://creativecommons.org/licenses/by-nc/4.0/',
  },
  {
    id: 'MIT',
    short: 'MIT',
    name: 'MIT License',
    url: 'https://opensource.org/license/mit',
  },
  {
    id: 'ARR',
    short: 'ARR',
    name: 'All Rights Reserved',
    url: null,
  },
];

export const DEFAULT_LICENSE = 'ARR';

/** @param {string} id */
export function getLicense(id) {
  return LICENSES.find((license) => license.id === id) || null;
}
