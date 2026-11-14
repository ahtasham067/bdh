import { isSpreadsheetBinary, parseCsv } from '../csv';

test('reads the product export, quoted and unquoted fields alike', () => {
  const text = [
    'Product ID,Product Name,Category,Size,Size ID,Price',
    '1,"Blue Ball Pen","Stationery","N/A",,50',
    '5,"Marker Set","Stationery","Small",1,200',
  ].join('\n');
  expect(parseCsv(text)).toEqual([
    ['Product ID', 'Product Name', 'Category', 'Size', 'Size ID', 'Price'],
    ['1', 'Blue Ball Pen', 'Stationery', 'N/A', '', '50'],
    ['5', 'Marker Set', 'Stationery', 'Small', '1', '200'],
  ]);
});

test('a quoted field keeps its commas, doubled quotes and line breaks', () => {
  expect(parseCsv('7,"Pens, blue","A4 ""premium"" pad","two\nlines",9')).toEqual([['7', 'Pens, blue', 'A4 "premium" pad', 'two\nlines', '9']]);
});

test('Windows line endings, a byte-order mark and a trailing newline', () => {
  expect(parseCsv('﻿ID,Name\r\n3,Geometry Box\r\n')).toEqual([
    ['ID', 'Name'],
    ['3', 'Geometry Box'],
  ]);
});

test('tells Excel workbooks from CSV text', () => {
  expect(isSpreadsheetBinary(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14]))).toBe(true);
  expect(isSpreadsheetBinary(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1]))).toBe(true);
  expect(isSpreadsheetBinary(new TextEncoder().encode('Product ID,Name'))).toBe(false);
});
