import type { FC } from 'react';

import AppModal from './app-modal';
import { AppShell } from './app-shell';
import { ApplicationActionContext } from './application-action-context';
import { WINDOW_CONTROLS } from './constants';
import NotificationSnackbar from './notification-snackbar';
import { ProjectStructureContext } from './project-structure-context';
import { Renderer } from './renderer';
import { useAppContainer } from './use-app-container';

const AppContainer: FC = () => {
  const {
    activeModalType,
    disabledItemIds,
    handleAction,
    handleWorkingScreenAction,
    handleCloseNotification,
    modalData,
    notifications,
    projectStructure,
    selectedActionIds
  } = useAppContainer();

  return (
    <>
      <AppShell
        controls={WINDOW_CONTROLS}
        disabledItemIds={disabledItemIds}
        onAction={handleAction}
        selectedActionIds={selectedActionIds}
      >
        <ApplicationActionContext.Provider value={handleAction}>
          <ProjectStructureContext.Provider value={projectStructure}>
            <Renderer />
          </ProjectStructureContext.Provider>
        </ApplicationActionContext.Provider>
      </AppShell>
      <AppModal modalData={modalData} onAction={handleWorkingScreenAction} projectPath={projectStructure.projectPath} type={activeModalType} />
      <NotificationSnackbar notifications={notifications} onClose={handleCloseNotification} />
    </>
  );
};

export default AppContainer;
