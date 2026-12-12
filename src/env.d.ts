/// <reference path="../.astro/types.d.ts" />

declare namespace App {
  interface Locals {
    cfContext?: ExecutionContext;
    lang?: import('./lib/i18n').SiteLang;
  }
}
