#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>
#import <node_api.h>

// Keep the completion state alive even if the system replies after our timeout.
@interface AWHNotificationResult : NSObject
@property(nonatomic, strong) dispatch_semaphore_t semaphore;
@property(nonatomic) NSInteger status;
@end
@implementation AWHNotificationResult
@end

typedef struct {
  napi_async_work work;
  napi_deferred deferred;
  bool request;
  NSInteger status;
} PermissionWork;

static void ReadSettings(UNUserNotificationCenter *center, AWHNotificationResult *result) {
  [center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
    result.status = settings.authorizationStatus;
    dispatch_semaphore_signal(result.semaphore);
  }];
}

static void Execute(napi_env env, void *data) {
  PermissionWork *work = data;
  work->status = -1;
  @autoreleasepool {
    @try {
      AWHNotificationResult *result = [AWHNotificationResult new];
      result.status = -1;
      result.semaphore = dispatch_semaphore_create(0);
      UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
      if (work->request) {
        [center requestAuthorizationWithOptions:UNAuthorizationOptionAlert
                            completionHandler:^(BOOL granted, NSError *error) {
          if (error) {
            dispatch_semaphore_signal(result.semaphore);
          } else {
            ReadSettings(center, result);
          }
        }];
      } else {
        ReadSettings(center, result);
      }
      // Authorization can remain open while the user considers the system prompt.
      int64_t seconds = work->request ? 120 : 5;
      if (dispatch_semaphore_wait(result.semaphore,
            dispatch_time(DISPATCH_TIME_NOW, seconds * NSEC_PER_SEC)) == 0) {
        work->status = result.status;
      }
    } @catch (NSException *exception) {
      work->status = -1;
    }
  }
}

static void Complete(napi_env env, napi_status status, void *data) {
  PermissionWork *work = data;
  const char *value = "unknown";
  if (status == napi_ok) {
    switch (work->status) {
      case UNAuthorizationStatusNotDetermined: value = "undetermined"; break;
      case UNAuthorizationStatusDenied: value = "denied"; break;
      case UNAuthorizationStatusAuthorized:
      case UNAuthorizationStatusProvisional: value = "granted"; break;
    }
  }
  napi_value result;
  napi_create_string_utf8(env, value, NAPI_AUTO_LENGTH, &result);
  napi_resolve_deferred(env, work->deferred, result);
  napi_delete_async_work(env, work->work);
  free(work);
}

static napi_value Start(napi_env env, napi_callback_info info) {
  void *request;
  napi_get_cb_info(env, info, NULL, NULL, NULL, &request);
  PermissionWork *work = calloc(1, sizeof(PermissionWork));
  if (!work) {
    napi_throw_error(env, NULL, "Unable to allocate notification request");
    return NULL;
  }
  work->request = request != NULL;
  napi_value promise, name;
  napi_create_promise(env, &work->deferred, &promise);
  napi_create_string_utf8(env, "notificationPermission", NAPI_AUTO_LENGTH, &name);
  if (napi_create_async_work(env, NULL, name, Execute, Complete, work, &work->work) != napi_ok ||
      napi_queue_async_work(env, work->work) != napi_ok) {
    napi_value unknown;
    napi_create_string_utf8(env, "unknown", NAPI_AUTO_LENGTH, &unknown);
    napi_resolve_deferred(env, work->deferred, unknown);
    if (work->work) napi_delete_async_work(env, work->work);
    free(work);
  }
  return promise;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor properties[] = {
    {"status", NULL, Start, NULL, NULL, NULL, napi_default, NULL},
    {"request", NULL, Start, NULL, NULL, NULL, napi_default, (void *)1},
  };
  napi_define_properties(env, exports, 2, properties);
  return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
