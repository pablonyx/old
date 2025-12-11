import { makeClient } from '@/shared/api/client';
import { SchedulesApi, BackendAppFeaturesSchedulesSchemasScheduleCreate, type ScheduleUpdate } from '@/generated';

const sdk = makeClient(SchedulesApi);

export const fetchSchedules = () => sdk.getSchedulesApiV1SchedulesGet();
export const createSchedule = (data: BackendAppFeaturesSchedulesSchemasScheduleCreate) => {
  return sdk.createNewScheduleApiV1SchedulesPost({ backendAppFeaturesSchedulesSchemasScheduleCreate: data })
    .catch(error => {
      console.error('Error creating schedule:', error);
      throw error;
    });
};
export const updateSchedule = (id: number, data: ScheduleUpdate) => sdk.updateExistingScheduleApiV1SchedulesScheduleIdPatch({ scheduleId: id, scheduleUpdate: data });
export const deleteSchedule = (id: number) => sdk.deleteExistingScheduleApiV1SchedulesScheduleIdDelete({ scheduleId: id });

export { sdk as _sdk };

// Type alias for better ergonomics
export type ScheduleCreate = BackendAppFeaturesSchedulesSchemasScheduleCreate;
