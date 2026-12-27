import { memo } from 'react';
import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { RedoclyApiDocsProps } from './RedoclyApiDocs.js';

import { RedoclyApiDocsComponent } from './RedoclyApiDocs.js';
import { RedocRoot } from './components/RedocRoot.js';
import { PortalScope } from './components/common/BodyPortal.js';
import { PrePaintColorModeScript } from './components/PrePaintColorModeScript.js';
import { globalOptionsAtom } from './jotai/store.js';
import { compose } from './utils/compose.js';
import { withRouter } from './hoc/withRouter.js';
import { withStoreProvider } from './hoc/withStoreProvider.js';
import { StandaloneThemeDataProvider } from './components/StandaloneThemeData.js';

const RedocComponent = (props: RedoclyApiDocsProps): ReactElement => (
  <StandaloneThemeDataProvider labels={useAtomValue(globalOptionsAtom).labels}>
    <RedocRoot>
      <PrePaintColorModeScript />
      <PortalScope>
        <RedoclyApiDocsComponent {...props} />
      </PortalScope>
    </RedocRoot>
  </StandaloneThemeDataProvider>
);

export const Redoc = compose(withStoreProvider, withRouter, memo)(RedocComponent);
